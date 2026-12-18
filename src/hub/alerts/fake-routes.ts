/**
 * Alert routes for the FakeHub in unit tests, roughly as a 0.21.2 hub answers them: the user's
 * history and quiet hours, and the user-alerts route that writes several systems at once.
 */
import type { FakeHub, FakeUser } from '../testing/fake-hub';
import type { TransportRequest, TransportResponse } from '../transport';
import { compareHistory, type AlertHistoryRecord, type QuietHoursRecord } from './records';

const json = (status: number, data: unknown): TransportResponse => ({
  kind: 'response',
  status,
  data,
  text: JSON.stringify(data),
});

const pbError = (status: number, message: string): TransportResponse =>
  json(status, { data: {}, message, status });

export interface FakeAlertData {
  history: Map<string, AlertHistoryRecord & { user: string }>;
  quietHours: Map<string, QuietHoursRecord & { user: string }>;
  /** Answer user-alerts writes with this status and message instead. */
  refuseWrites: { status: number; message: string } | null;
}

let ids = 0;

const strip = <T extends { user: string }>({ user: _user, ...rest }: T) => rest;

/** Applies the history filters the alerts module sends. */
function matches(record: AlertHistoryRecord, filter: string | undefined): boolean {
  if (!filter) return true;
  if (filter === 'resolved = null') return !record.resolved;
  const cursor = /^created < "([^"]*)" \|\| \(created = "[^"]*" && id < "([^"]*)"\)$/.exec(filter);
  if (!cursor) throw new Error(`fake hub: unknown filter ${filter}`);
  return compareHistory(record, { id: cursor[2]!, created: cursor[1]! }) > 0;
}

export function installAlertRoutes(fake: FakeHub): FakeAlertData {
  const data: FakeAlertData = { history: new Map(), quietHours: new Map(), refuseWrites: null };

  fake.routes.push((req: TransportRequest, line: string, user: FakeUser) => {
    const query = req.query ?? {};
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (line === 'GET /api/collections/alerts_history/records') {
      const filter = query.filter === undefined ? undefined : String(query.filter);
      const perPage = Number(query.perPage ?? 30);
      const all = [...data.history.values()]
        .filter((r) => r.user === user.id && matches(r, filter))
        .sort(compareHistory)
        .map((r) => {
          // Like PocketBase, the system comes along only when asked for.
          const system = query.expand === 'system' ? fake.systems.get(r.system ?? '') : undefined;
          return { ...strip(r), ...(system ? { expand: { system: { name: system.name } } } : {}) };
        });
      const pageNumber = Number(query.page ?? 1);
      return json(200, { items: all.slice((pageNumber - 1) * perPage, pageNumber * perPage) });
    }

    if (line === 'GET /api/collections/quiet_hours/records') {
      const items = [...data.quietHours.values()].filter((r) => r.user === user.id).map(strip);
      return json(200, { items });
    }

    const quiet = /^(POST|PATCH|DELETE) \/api\/collections\/quiet_hours\/records(?:\/(.+))?$/.exec(
      line,
    );
    if (quiet) {
      const [, method, id] = quiet;
      if (method === 'POST') {
        if (body.user !== user.id) return pbError(400, 'Failed to create record.');
        const record = {
          id: `q${++ids}`,
          user: user.id,
          system: String(body.system ?? ''),
          type: String(body.type),
          start: String(body.start),
          end: String(body.end),
        };
        data.quietHours.set(record.id, record);
        fake.emit('quiet_hours', 'create', strip(record));
        return json(200, strip(record));
      }
      const existing = data.quietHours.get(decodeURIComponent(id ?? ''));
      if (!existing || existing.user !== user.id) {
        return pbError(404, "The requested resource wasn't found.");
      }
      if (method === 'DELETE') {
        data.quietHours.delete(existing.id);
        fake.emit('quiet_hours', 'delete', strip(existing));
        return { kind: 'response', status: 204, data: null, text: '' };
      }
      const updated = { ...existing, ...(body as Partial<QuietHoursRecord>), user: user.id };
      data.quietHours.set(updated.id, updated);
      fake.emit('quiet_hours', 'update', strip(updated));
      return json(200, strip(updated));
    }

    if (line === 'POST /api/beszel/user-alerts' || line === 'DELETE /api/beszel/user-alerts') {
      if (data.refuseWrites) return pbError(data.refuseWrites.status, data.refuseWrites.message);
      const name = String(body.name ?? '');
      const systems = Array.isArray(body.systems) ? (body.systems as string[]) : [];
      if (!name || systems.length === 0) return pbError(400, 'Bad data');
      for (const system of systems.filter((s) => fake.systems.has(s))) {
        const existing = [...fake.alerts.values()].find(
          (a) => a.user === user.id && a.system === system && a.name === name,
        );
        if (line.startsWith('DELETE')) {
          if (!existing) continue;
          fake.alerts.delete(existing.id);
          fake.emit('alerts', 'delete', strip(existing));
          continue;
        }
        if (existing && body.overwrite !== true) continue;
        const record = {
          id: existing?.id ?? `a${++ids}`,
          user: user.id,
          system,
          name,
          triggered: existing?.triggered ?? false,
          value: Number(body.value),
          min: Number(body.min),
        };
        fake.alerts.set(record.id, record);
        fake.emit('alerts', existing ? 'update' : 'create', strip(record));
      }
      return json(200, { success: true });
    }
    return null;
  });
  return data;
}

// Entry point for the package.json scripts: up, seed, reset, agent.

import { runAgents } from "./agent.ts";
import { VOLUME, compose, log, sh, waitForHealthy } from "./hub.ts";
import { seed } from "./seed.ts";

const cmd = process.argv[2];

switch (cmd) {
  case "up":
    await compose("up", "-d");
    await waitForHealthy();
    await seed();
    await runAgents();
    break;
  case "seed":
    await seed();
    break;
  case "agent":
    await waitForHealthy();
    await runAgents();
    break;
  case "reset":
    await compose("down", "--volumes", "--remove-orphans");
    await sh(["docker", "volume", "rm", "-f", VOLUME], { quiet: true, allowFail: true });
    log(`hub stopped and volume ${VOLUME} deleted`);
    break;
  case "down":
    await compose("stop");
    log("hub stopped (data kept)");
    break;
  default:
    console.log("usage: bun src/cli.ts up|seed|agent|reset|down");
    process.exit(2);
}

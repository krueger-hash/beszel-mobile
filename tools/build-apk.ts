/**
 * Builds a release APK for the Android emulator: `bun run apk`.
 * Pass an ABI for a phone: `bun run apk arm64-v8a`. Add `--debug` for a development build.
 *
 * On Windows the native build exceeds the 260 character path limit from most folders. It
 * repeats the source path inside its staging folder, so we stage in a short folder and have
 * CMake hash long object names. The limit must stay above the folder length or CMake ignores it.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const args = process.argv.slice(2);
const debug = args.includes('--debug');
const abi = args.find((arg) => !arg.startsWith('--')) ?? 'x86_64';
const windows = process.platform === 'win32';

function run(command: string, args: string[], cwd: string): void {
  // cmd.exe splits on spaces, and Windows needs it to start .bat and .cmd files.
  const quote = (part: string) => (windows && part.includes(' ') ? `"${part}"` : part);
  const result = spawnSync(quote(command), args.map(quote), {
    cwd,
    stdio: 'inherit',
    shell: windows,
  });
  if (result.status !== 0) throw new Error(`${command} failed with exit code ${result.status}`);
}

/** A Gradle init script that keeps every module's native build paths short. */
function shortPathsScript(): string {
  const checkout = createHash('sha1').update(root).digest('hex').slice(0, 4);
  const staging = path.join(homedir(), '.cxx', checkout).replaceAll('\\', '/');
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'apk-')), 'short-paths.gradle');
  writeFileSync(
    file,
    `allprojects { project ->
  def move = {
    def id = Integer.toHexString(project.path.hashCode())
    project.android.externalNativeBuild.cmake.buildStagingDirectory = new File("${staging}/" + id)
    project.android.defaultConfig.externalNativeBuild.cmake.arguments("-DCMAKE_OBJECT_PATH_MAX=250")
  }
  plugins.withId("com.android.library", move)
  plugins.withId("com.android.application", move)
}
`,
  );
  return file;
}

run('bunx', ['expo', 'prebuild', '--platform', 'android', '--no-install'], root);
const android = path.join(root, 'android');
run(
  path.join(android, windows ? 'gradlew.bat' : 'gradlew'),
  [
    debug ? ':app:assembleDebug' : ':app:assembleRelease',
    `-PreactNativeArchitectures=${abi}`,
    '--console=plain',
    ...(windows ? ['-I', shortPathsScript()] : []),
  ],
  android,
);
const variant = debug ? 'debug' : 'release';
console.log(path.join(android, `app/build/outputs/apk/${variant}/app-${variant}.apk`));

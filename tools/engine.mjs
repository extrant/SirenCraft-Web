// 编译引擎（C# → WebAssembly）。优先用 .dotnet/sdk 里的那份 SDK，没有就用系统的
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
const own = resolve('.dotnet/sdk', process.platform === 'win32' ? 'dotnet.exe' : 'dotnet');
const env = { ...process.env, DOTNET_CLI_TELEMETRY_OPTOUT: '1' };
if (existsSync(own)) env.DOTNET_ROOT = resolve('.dotnet/sdk');
process.exit(spawnSync(existsSync(own) ? own : 'dotnet', ['publish', 'wasm', '-c', 'Release', '-o', 'wasm/dist', '-v', 'q'], { stdio: 'inherit', env }).status ?? 1);

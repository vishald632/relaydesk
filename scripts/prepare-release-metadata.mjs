import {readFile,writeFile,mkdir} from 'node:fs/promises';
const root = new URL('../', import.meta.url);
const pkg = JSON.parse(await readFile(new URL('package.json',root),'utf8'));
const props = await readFile(new URL('agent/windows-native/Directory.Build.props',root),'utf8');
const version = props.match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
if (!version || !/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error('Invalid release version metadata.');
const runtime = await readFile(new URL('agent/windows-native/RelayDesk.Agent.Desktop/AgentRuntime.cs',root),'utf8');
const api = await readFile(new URL('agent/windows-native/RelayDesk.Agent.Core/RelayDeskApiClient.cs',root),'utf8');
if (!runtime.includes(`public const string Version = "${version}"`) || !api.includes(`RelayDesk-Native-Agent/${version}`)) throw new Error('Native agent version differs from Directory.Build.props. Align the native runtime and User-Agent before building.');
const expectedNative = [
  ['agent/windows-native/installer/RelayDesk.wxs',`Version="${version}"`],
  ['agent/windows-native/RelayDesk.Setup/Program.cs',`ProductVersion = "${version}"`],
  ['agent/windows-native/RelayDesk.Bootstrap/Bootstrap.cs',`AssemblyVersion("${version}.0")`],
  ['agent/windows-native/RelayDesk.Bootstrap/Bootstrap.cs',`AssemblyFileVersion("${version}.0")`],
];
for(const [path,expected] of expectedNative) {
  if(!(await readFile(new URL(path,root),'utf8')).includes(expected))
    throw Error('Native packaging version differs from Directory.Build.props: '+path);
}
await writeFile(new URL('worker/release-metadata.js',root),`// Generated from package.json and native Directory.Build.props.\nexport const CURRENT_NATIVE_AGENT_VERSION = ${JSON.stringify(version)};\nexport const DASHBOARD_VERSION = ${JSON.stringify(pkg.version)};\n`);
await mkdir(new URL('frontend/admin/src/generated/',root),{recursive:true});
await writeFile(new URL('frontend/admin/src/generated/release-version.ts',root),`export const dashboardVersion = ${JSON.stringify(pkg.version)};\n`);

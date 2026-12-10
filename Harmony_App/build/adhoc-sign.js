// Ad-hoc sign the packed app (no Apple developer account needed). Without a valid signature,
// Apple Silicon Macs call the app "damaged"; with it, Gatekeeper only asks once to confirm.
const { execFileSync } = require('child_process');
const path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const appPath = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.app');
  // The entitlements file declares microphone use (needed if the app is ever signed with the hardened runtime).
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', '--entitlements', path.join(__dirname, 'entitlements.mac.plist'), appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' });
  console.log('  • ad-hoc signed  ' + appPath);
};

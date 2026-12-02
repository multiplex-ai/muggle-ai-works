const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs");
const os = require("os");

const zipPath = path.join(os.tmpdir(), "fx.zip");
console.log("tmpdir:", os.tmpdir());
const runCase = (label, env, done) => {
  const destDir = fs.mkdtempSync(path.join(os.tmpdir(), "fx-" + label + "-"));
  const script = "(Get-Command Expand-Archive).Module | Format-Table Name,Version,Path -AutoSize | Out-String -Width 300; Expand-Archive -Path '" + zipPath + "' -DestinationPath '" + destDir + "' -Force; \"exit-ok=$?\"";
  execFile("powershell", ["-command", script], { windowsHide: true, env: env }, (error, stdout, stderr) => {
    console.log("== " + label + " dest=" + destDir);
    console.log("error:", error && error.message);
    console.log("stdout:", stdout);
    console.log("stderr:", stderr);
    console.log("files:", fs.readdirSync(destDir));
    done();
  });
};
const cleanEnv = { ...process.env };
delete cleanEnv.PSModulePath;
runCase("inherited", process.env, () => runCase("no-psmodulepath", cleanEnv, () => {}));

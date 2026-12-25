const { execFileSync } = require("child_process"); const W = process.cwd().replace(/\\/g, "/");
const page = process.argv[2] || "cmp.html";
const dom = execFileSync("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--disable-gpu", "--allow-file-access-from-files", "--enable-logging=stderr", "--v=0", "--virtual-time-budget=30000", "--user-data-dir=" + W + "/profcmp-390", "--dump-dom", "file:///" + W + "/" + page], { encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "pipe"] });
const i = dom.indexOf("<pre id=\"out\">"); console.log(i < 0 ? dom.slice(0, 500) : dom.slice(i + 14, dom.indexOf("</pre>")).replace(/&gt;/g, ">") || "(empty)");

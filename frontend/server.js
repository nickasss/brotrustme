// Bro, Trust Me: tiny web server for the game page (no extra packages needed).
//
//   npm run ui   ->  http://localhost:3000
//
// It serves three things:
//   /              the page in frontend/public (HTML, CSS, JS)
//   /config.json   the contract address (from the Ignition deployment) and ABI (from the compile)
//   /rpc           a pass-through to the Hardhat node, so the page can read the chain
//                  (and use the node's test accounts when MetaMask isn't used)
// It only listens on 127.0.0.1, so nothing outside this computer can reach it.

const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(__dirname, "public");
const PORT = Number(process.env.PORT) || 3000;
const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8545";

const ARTIFACT = path.join(ROOT, "artifacts", "contracts", "BroTrustMe.sol", "BroTrustMe.json");
const DEPLOYED = path.join(ROOT, "ignition", "deployments", "chain-31337", "deployed_addresses.json");
const ETHERS = path.join(ROOT, "node_modules", "ethers", "dist", "ethers.umd.min.js");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Address and ABI are read fresh on every request, so a redeploy is picked up without restarting.
function loadConfig() {
  if (!fs.existsSync(ARTIFACT)) {
    throw new Error("The contract isn't compiled yet. Run: npx hardhat compile");
  }
  let address = process.env.CONTRACT_ADDRESS;
  if (!address && fs.existsSync(DEPLOYED)) {
    address = readJson(DEPLOYED)["BroTrustMeModule#BroTrustMe"];
  }
  if (!address) {
    throw new Error("No deployment found. Start the node, then run: npm run deploy");
  }
  return { address, chainId: 31337, abi: readJson(ARTIFACT).abi };
}

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

function sendJson(res, status, data) {
  send(res, status, TYPES[".json"], JSON.stringify(data));
}

function sendFile(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "text/plain", "Not found");
    send(res, 200, TYPES[path.extname(file)] || "application/octet-stream", data);
  });
}

// Forward a JSON-RPC request to the Hardhat node and return its answer.
async function proxyRpc(req, res) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks).toString("utf8");
  try {
    const answer = await fetch(RPC_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    send(res, answer.status, TYPES[".json"], await answer.text());
  } catch {
    sendJson(res, 502, {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: `Hardhat node not reachable at ${RPC_URL}. Run: npx hardhat node` },
    });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname === "/rpc" && req.method === "POST") return proxyRpc(req, res);

  if (url.pathname === "/config.json") {
    try {
      return sendJson(res, 200, loadConfig());
    } catch (e) {
      return sendJson(res, 503, { error: e.message });
    }
  }

  if (url.pathname === "/vendor/ethers.umd.min.js") return sendFile(res, ETHERS);

  // Static files from frontend/public (never outside it).
  const wanted = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const file = path.join(PUBLIC, path.normalize(wanted));
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, "text/plain", "Forbidden");
  sendFile(res, file);
});

server.on("error", (e) => {
  if (e.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. The page may already be running: open http://localhost:${PORT}`);
    console.error(`Or start it on another port:  $env:PORT = '3001'; npm run ui`);
    process.exit(1);
  }
  throw e;
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Bro, Trust Me is running at http://localhost:${PORT}`);
  console.log(`Reading the chain from ${RPC_URL}. Press Ctrl+C to stop.`);
});

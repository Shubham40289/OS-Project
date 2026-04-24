import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getScenarioCatalog } from "./simulationData.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");

const app = express();
const scenarios = getScenarioCatalog();

app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "Harry OS Process Lifecycle Visualization Tool",
    generatedAt: new Date().toISOString(),
  });
});

app.get("/api/project", (_req, res) => {
  res.json({
    title: "Harry OS",
    subtitle: "Visualizing how processes move through the operating system lifecycle.",
    stack: ["HTML", "CSS", "TypeScript", "JavaScript", "Node.js", "Express"],
    objectives: [
      "Show creation, ready, running, waiting, and terminated states clearly.",
      "Highlight scheduling decisions and context switching events.",
      "Track CPU, memory, and I/O usage during process execution.",
      "Compare FCFS, Round Robin, and Priority scheduling behavior.",
    ],
  });
});

app.get("/api/scenarios", (_req, res) => {
  res.json({ scenarios });
});

app.use(express.static(distDir));
app.get("*", (_req, res) => {
  res.sendFile(path.join(distDir, "index.html"));
});

const port = Number(process.env.PORT || 8787);
app.listen(port, () => {
  console.log(`Harry OS server listening on http://localhost:${port}`);
});

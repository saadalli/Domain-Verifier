import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";

const app: Express = express();

app.use((req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on("finish", () => {
    logger.info(
      {
        req: {
          method: req.method,
          url: req.url?.split("?")[0],
        },
        res: { statusCode: res.statusCode },
        responseTime: Date.now() - start,
      },
      "request completed",
    );
  });
  next();
});
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req, res) => {
  res.json({
    name: "Domain Verifier API",
    ok: true,
    endpoints: {
      health: "/api/healthz",
      stats: "/api/stats",
      jobs: "/api/jobs",
    },
  });
});

app.use("/api", router);

export default app;

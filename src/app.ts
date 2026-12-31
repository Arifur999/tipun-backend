import express, { Application } from "express";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler.js";
import notFound from "./app/middleware/notFound.js";
import { requestId } from "./app/middleware/requestId.js";
import { requestLogger } from "./app/middleware/requestLogger.js";
import { securityHeaders } from "./app/middleware/securityHeaders.js";
import { indexRoute } from "./app/routes/index.js";
import { env } from "./config/env.js";

const app: Application = express();

app.disable("x-powered-by");
app.use(requestId);
app.use(securityHeaders);
if (env.NODE_ENV !== "test") app.use(requestLogger);
// No CORS: browsers talk to our website, and only servers talk to this API
app.use(express.json({ limit: "20kb" }));

app.use("/api/v1", indexRoute);

app.use(notFound);
app.use(globalErrorHandler);

export default app;

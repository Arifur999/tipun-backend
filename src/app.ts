import express, { Application } from "express";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler.js";
import notFound from "./app/middleware/notFound.js";
import { requestId } from "./app/middleware/requestId.js";
import { requestLogger } from "./app/middleware/requestLogger.js";
import { securityHeaders } from "./app/middleware/securityHeaders.js";
import { PublicApiRoutes } from "./app/module/api/api.route.js";
import { indexRoute } from "./app/routes/index.js";
import { env } from "./config/env.js";

const app: Application = express();

app.disable("x-powered-by");
app.set("trust proxy", env.PROXY_HOPS);
app.use(requestId);
app.use(securityHeaders);
if (env.NODE_ENV !== "test") app.use(requestLogger);
// No CORS: browsers talk to our website, and only servers talk to this API

app.use("/api/v1", indexRoute);
// For the software of customers
app.use("/v1", PublicApiRoutes);

app.use(notFound);
app.use(globalErrorHandler);

export default app;

import { handleRequest } from "./app";
import type { ExecutionContext, Env } from "./types";

export default {
  fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    return handleRequest(request, env, ctx);
  },
};

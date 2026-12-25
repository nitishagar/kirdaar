// Public site only: pages and files never reach this Worker, they come from the edge nearest the reader.
// API calls are passed to the private kirdaar-api Worker, which runs beside the database.
type FrontEnv = { API: { fetch(request: Request): Promise<Response> } };

export default {
  fetch(request: Request, env: FrontEnv): Promise<Response> {
    return env.API.fetch(request);
  },
};

import { createWorkerApp, type WorkerBindings } from './app.js';

const app = createWorkerApp();

export default {
  async fetch(request: Request, env: WorkerBindings, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return app.fetch(request, env, ctx);
    }
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Static assets binding unavailable in standalone Worker mode.', {
      status: 404,
    });
  },
};

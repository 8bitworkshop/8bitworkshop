
import fs from 'fs';
import path from 'path';
import express, { Request, Response } from 'express';
import cors from 'cors';
import { WorkerBuildStep, WorkerFileUpdate } from '../../common/workertypes';
import { ServerBuildEnv, TOOLS, findBestTool } from './buildenv';

/*
## Tool Server (not yet used)

```sh
npm run server
xattr -dr com.apple.quarantine llvm-mos/bin/* # macOS only
curl http://localhost:3009/test
go to: http://localhost:8000/?platform=c64&file=hello.c&tool=llvm-mos
```

It compiles whatever it is sent, and compilers can read local files (#include,
#embed), so by default it only listens on this machine and only answers our own
dev server. Environment variables:

_8BITWS_SERVER_HOST      address to listen on (default 127.0.0.1)
_8BITWS_ALLOWED_ORIGINS  comma-separated web origins that may use it
*/

////////////////////

const app = express();

const ALLOWED_ORIGINS = (process.env['_8BITWS_ALLOWED_ORIGINS'] || 'http://localhost:8000,http://127.0.0.1:8000').split(',');

// CORS headers only stop other sites from reading the response, so refuse their
// requests too. This also stops DNS rebinding, since the Origin is still theirs.
// Non-browser clients (curl) send no Origin.
app.use((req: Request, res: Response, next) => {
    const origin = req.headers.origin;
    if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        res.status(403).send('Origin not allowed');
        return;
    }
    next();
});

app.use(cors({ origin: ALLOWED_ORIGINS }));

app.use(express.json({ limit: 1024*1024 })); // limit 1 MB

app.get('/info', (req: Request, res: Response) => {
    // send a list of supported tools
    res.json({ tools: TOOLS });
});

app.get('/test1', async (req: Request, res: Response, next) => {
    // quick test of the build
    try {
        const updates: WorkerFileUpdate[] = [{ path: 'test.c', data: 'int main() { return 0; }' }];
        const buildStep: WorkerBuildStep = { tool: 'llvm-mos', platform: 'c64', files: ['test.c'] };
        const env = new ServerBuildEnv(SERVER_ROOT, 'test', TOOLS[0]);
        const result = await env.compileAndLink(buildStep, updates);
        res.json(result);
    } catch (err) {
        return next(err);
    }
});

app.get('/test2', async (req: Request, res: Response, next) => {
    // quick test of the build
    try {
        const updates: WorkerFileUpdate[] = [{ path: 'test.c', data: 'int main() { return 0; }' }];
        const buildStep: WorkerBuildStep = { tool: 'oscar64', platform: 'c64', files: ['test.c'] };
        const env = new ServerBuildEnv(SERVER_ROOT, 'test', TOOLS[1]);
        const result = await env.compileAndLink(buildStep, updates);
        res.json(result);
    } catch (err) {
        return next(err);
    }
});

app.post('/build', async (req: Request, res: Response, next) => {
    try {
        const updates: WorkerFileUpdate[] = req.body.updates;
        const buildStep: WorkerBuildStep = req.body.buildStep;
        const sessionID = req.body.sessionID;
        const bestTool = findBestTool(buildStep);
        const env = new ServerBuildEnv(SERVER_ROOT, sessionID, bestTool);
        const result = await env.compileAndLink(buildStep, updates);
        res.json(result);
    } catch (err) {
        return next(err);
    }
});

// Catch errors
app.use((err: Error, req: Request, res: Response, next: Function) => {
    console.error(err.stack);
    res.status(500).send('Something broke!');
});

// Start the server
const port = 3009;
const host = process.env['_8BITWS_SERVER_HOST'] || '127.0.0.1';

const SERVER_ROOT = process.env['_8BITWS_SERVER_ROOT'] || path.resolve('./server-root');
const SESSION_ROOT = path.join(SERVER_ROOT, 'sessions');
if (!fs.existsSync(SESSION_ROOT)) {
    fs.mkdirSync(SESSION_ROOT);
}
process.chdir(SESSION_ROOT);

app.listen(port, host, () => {
    console.log(`Server is listening on ${host}:${port}`);
});

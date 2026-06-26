import { createApp } from "./app";
import { loadConfig } from "./config/env";

const config = loadConfig();
const server = createApp();

server.listen(config.port, () => {
  console.log(`Sama Mentor listening on http://localhost:${config.port}`);
});

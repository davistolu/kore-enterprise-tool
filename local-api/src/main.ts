import { readConfig, VERSION } from './config';
import { webServer } from './http/web';
import { OfficeServer } from './office-server';

async function main() {
  const config = readConfig();
  const office = new OfficeServer(config);
  await office.start();
  const web = webServer(office);
  await new Promise<void>((ok, fail) => web.once('error', fail).listen(config.port, config.host, ok));
  console.log(`Korè office server ${VERSION} is running at ${config.tls ? 'https' : 'http'}://localhost:${config.port}`);
  const stop = () => {
    web.close();
    web.closeAllConnections();
    office.stop();
    process.exit(0);
  };
  // The Windows service has no signal to send. It closes our input instead, which also happens if it is ended by force.
  if (process.env.KORE_SERVICE) process.stdin.on('close', stop).resume();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e: Error) => {
  console.error(`The office server could not start: ${e.message}`);
  process.exit(1);
});

import { createRelayServer } from '../../relay.mjs';

const server = createRelayServer();
server.listen(Number(process.env.PORT));
export default server;

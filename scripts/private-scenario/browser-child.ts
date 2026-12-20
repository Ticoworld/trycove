import {runPrivateScenario, type ScenarioGate} from '../run-private-scenario';

function gate(event: ScenarioGate) {
  return new Promise<void>((resolve, reject) => {
    const disconnected = () => {
      process.off('message', resume);
      reject(new Error('The scenario supervisor disconnected.'));
    };
    const resume = (message: unknown) => {
      process.off('disconnect', disconnected);
      if (message === 'continue') resolve();
      else reject(new Error('The prepared scenario expired.'));
    };
    process.once('disconnect', disconnected);
    process.once('message', resume);
    if (process.send && process.connected) process.send({event});
    else disconnected();
  });
}

runPrivateScenario(process.argv[2] ?? '', gate).then(result => {
  if (process.connected) process.send?.({result}, () => process.disconnect());
}).catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});

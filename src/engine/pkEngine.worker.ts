import { runModelingRequest } from './inProcessPkEngine';
import { type WorkerRequestMessage, type WorkerResponseMessage } from './workerProtocol';

/** The worker-global API this file uses. The project compiles against the DOM lib, not WebWorker. */
interface ModelingWorkerScope {
  onmessage: ((event: MessageEvent<WorkerRequestMessage>) => void) | null;
  postMessage(message: WorkerResponseMessage): void;
}

const workerScope = self as unknown as ModelingWorkerScope;

workerScope.onmessage = ({ data }) => {
  workerScope.postMessage({ id: data.id, outcome: runModelingRequest(data.request) });
};

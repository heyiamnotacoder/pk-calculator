import { type ModelingOutcome, type ModelingRequest } from './pkEngine';

/** Main thread → worker. */
export interface WorkerRequestMessage {
  readonly id: number;
  readonly request: ModelingRequest;
}

/** Worker → main thread. */
export interface WorkerResponseMessage {
  readonly id: number;
  readonly outcome: ModelingOutcome;
}

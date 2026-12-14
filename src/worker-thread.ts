import { parentPort } from "node:worker_threads";
import { performTask, WorkerTask } from "./worker-task";

if (parentPort) {
  parentPort.on("message", (task: WorkerTask) => {
    void performTask(task).then((message) => parentPort!.postMessage(message));
  });
}

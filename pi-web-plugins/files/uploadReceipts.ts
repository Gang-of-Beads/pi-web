import type { WorkspacePanelContext } from "@gang-of-beads/pi-web/plugin-api";
import { describeFilesError } from "./hostUi";
import { cancelWorkspaceUploadBatch, completeWorkspaceUploadBatch, createWorkspaceUploadBatchState, failWorkspaceUploadBatch, updateWorkspaceUploadBatchProgress, type WorkspaceUploadBatchState } from "./uploadBatches";

interface Receipt {
  readonly target: string;
  batch: WorkspaceUploadBatchState;
  cancel?: () => void;
}

function targetOf({ machine, workspace }: WorkspacePanelContext): string {
  return JSON.stringify([machine.id, workspace.projectId, workspace.id, workspace.path]);
}

/** A batch belongs to the activation, not the particular explorer that started it. */
export class UploadReceipts {
  private sequence = 0;
  private readonly receipts = new Map<string, Receipt>();

  constructor(private readonly changed: () => void) {}

  list(context: WorkspacePanelContext): WorkspaceUploadBatchState[] {
    const target = targetOf(context);
    return [...this.receipts.values()].filter((row) => row.target === target).map((row) => row.batch).reverse();
  }

  cancel(id: string): void {
    this.receipts.get(id)?.cancel?.();
  }

  dismiss(id: string): void {
    if (this.receipts.get(id)?.batch.status === "uploading") return;
    this.receipts.delete(id);
    this.changed();
  }

  async start(context: WorkspacePanelContext, files: readonly File[], options: { destinationFolder: string; createDirs: boolean; overwrite: boolean }): Promise<string | undefined> {
    const id = `workspace-upload-${String(++this.sequence)}`;
    const batch = createWorkspaceUploadBatchState({ id, workspaceId: context.workspace.id, destinationFolder: options.destinationFolder, files, startedAt: new Date().toISOString() });
    const receipt: Receipt = { target: targetOf(context), batch };
    this.receipts.set(id, receipt);
    try {
      const task = context.files.uploadFiles(files, {
        ...options,
        onProgress: (progress) => {
          receipt.batch = updateWorkspaceUploadBatchProgress(receipt.batch, progress);
          this.changed();
        },
      });
      receipt.cancel = () => { task.cancel(); };
      this.changed();
      const responses = await task.promise;
      receipt.batch = completeWorkspaceUploadBatch(receipt.batch, responses, new Date().toISOString());
      return responses[0]?.path;
    } catch (error) {
      const at = new Date().toISOString();
      receipt.batch = error instanceof Error && error.name === "WorkspaceUploadCancelledError"
        ? cancelWorkspaceUploadBatch(receipt.batch, at)
        : failWorkspaceUploadBatch(receipt.batch, describeFilesError(error), at);
      return undefined;
    } finally {
      delete receipt.cancel;
      this.changed();
    }
  }
}

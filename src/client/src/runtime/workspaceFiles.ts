import type { DeleteWorkspaceFileResponse, FileContentResponse, FileTreeResponse, MoveWorkspaceFileOptions, MoveWorkspaceFileResponse, WriteWorkspaceFileOptions, WriteWorkspaceFileResponse, Workspace } from "../api";
import type { WorkspaceUploadBatchProgress } from "../../../shared/pluginApiTypes";
import { DEFAULT_WORKSPACE_UPLOADS_FOLDER, uploadWorkspaceFiles } from "../api/workspaceUploads";
import { workspaceFilePreviewUrl, workspaceFileStageUrl } from "../api/urls";
import { createStagedFile } from "../media/stagedFile";
import { pageNetworkEstimate } from "../media/networkEstimate";
import { MAX_INLINE_PREVIEW_BYTES, MAX_MEDIA_PREVIEW_BYTES } from "../../../shared/workspaceFiles";
import type { WorkspaceFiles } from "../../../plugin-api";

/**
 * API surface the workspace files helper needs. Structurally satisfied by
 * `workspacesApi`; declared here so the helper stays testable with fakes.
 */
export interface WorkspaceFilesApi {
  workspaceFile(projectId: string, workspaceId: string, path: string, machineId?: string): Promise<FileContentResponse>;
  workspaceTree(projectId: string, workspaceId: string, path?: string, machineId?: string): Promise<FileTreeResponse>;
  writeWorkspaceFile(projectId: string, workspaceId: string, path: string, content: string | Uint8Array, options?: WriteWorkspaceFileOptions, machineId?: string): Promise<WriteWorkspaceFileResponse>;
  deleteWorkspaceFile(projectId: string, workspaceId: string, path: string, machineId?: string): Promise<DeleteWorkspaceFileResponse>;
  moveWorkspaceFile(projectId: string, workspaceId: string, fromPath: string, toPath: string, options?: MoveWorkspaceFileOptions, machineId?: string): Promise<MoveWorkspaceFileResponse>;
}

/**
 * Build the `files` helper exposed to workspace panel and label callbacks.
 * Every call is bound to the callback's workspace and machine, so local and
 * federated machines behave the same. `onFilesChanged` runs after a mutation
 * succeeds so the host can refresh its file explorer.
 */
export function createWorkspaceFiles(api: WorkspaceFilesApi, { projectId, id }: Pick<Workspace, "id" | "projectId">, machineId: string, onFilesChanged?: () => void, uploadFolder = DEFAULT_WORKSPACE_UPLOADS_FOLDER, visit?: AbortSignal, owner?: AbortSignal): WorkspaceFiles {
  return {
    readFile: async (path) => {
      visit?.throwIfAborted();
      return api.workspaceFile(projectId, id, path, machineId);
    },
    listFiles: async (path) => {
      visit?.throwIfAborted();
      return api.workspaceTree(projectId, id, path, machineId);
    },
    writeFile: async (path, content, options) => {
      visit?.throwIfAborted();
      const result = await api.writeWorkspaceFile(projectId, id, path, content, options, machineId);
      if (visit?.aborted !== true) onFilesChanged?.();
      return result;
    },
    deleteFile: async (path) => {
      visit?.throwIfAborted();
      const result = await api.deleteWorkspaceFile(projectId, id, path, machineId);
      if (visit?.aborted !== true) onFilesChanged?.();
      return result;
    },
    moveFile: async (fromPath, toPath, options) => {
      visit?.throwIfAborted();
      const result = await api.moveWorkspaceFile(projectId, id, fromPath, toPath, options, machineId);
      if (visit?.aborted !== true) onFilesChanged?.();
      return result;
    },
    previewUrl: (path, options) => {
      visit?.throwIfAborted();
      return workspaceFilePreviewUrl(projectId, id, path, { ...options, machineId });
    },
    limits: { inlinePreviewBytes: MAX_INLINE_PREVIEW_BYTES, mediaPreviewBytes: MAX_MEDIA_PREVIEW_BYTES },
    stagedFile: (path, request) => {
      visit?.throwIfAborted();
      const version = `${String(request.version.size)}-${String(Date.parse(request.version.modifiedAt))}`;
      return createStagedFile({
        stageUrl: (stage) => workspaceFileStageUrl(projectId, id, path, stage, version, machineId),
        originalUrl: workspaceFilePreviewUrl(projectId, id, path, { modifiedAt: request.version.modifiedAt, machineId }),
        network: pageNetworkEstimate,
      }, request, visit);
    },
    uploadFolder,
    uploadFiles: (files, options) => {
      if (visit?.aborted === true) return { promise: Promise.reject(new DOMException("This workspace visit ended.", "AbortError")), cancel: () => undefined };
      return uploadWorkspaceFiles(projectId, id, [...files], {
        ...(options?.destinationFolder === undefined ? {} : { destinationFolder: options.destinationFolder }),
        ...(options?.createDirs === undefined ? {} : { createDirs: options.createDirs }),
        ...(options?.overwrite === undefined ? {} : { overwrite: options.overwrite }),
        machineId,
        onProgress: (progress: WorkspaceUploadBatchProgress) => { if (owner?.aborted !== true) options?.onProgress?.(progress); },
      });
    },
  };
}

/**
 * Getting a seller's photo from the browser to the listing.
 *
 * Three steps, in this order, because that is the order the API enforces:
 *
 *   1. POST /api/listings/{id}/photos/presign  → a one-time upload URL and the key it belongs to
 *   2. PUT  that URL with the bytes            → straight to storage (R2, or the API's disk in dev)
 *   3. POST /api/listings/{id}/photos          → the API checks the object exists, then records it
 *
 * The listing has to exist first, which is why the sell form saves the listing and then uploads.
 */

import { apiMutate } from "@/lib/api";
import { photoFailureMessage } from "@/lib/listing-form";

export interface UploadedPhoto {
  id: string;
  imageUrl: string;
}

interface PresignResponse {
  uploadUrl: string;
  objectKey: string;
  publicUrl: string;
  expiresAt: string;
}

/** A photo that did not upload, with the sentence the form shows beside it. */
export class PhotoUploadError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "PhotoUploadError";
    this.status = status;
  }
}

function statusOf(cause: unknown): number {
  const value = (cause as { status?: unknown })?.status;
  return typeof value === "number" ? value : 0;
}

/** PUT the bytes. XHR rather than fetch because it reports upload progress on the thumbnail. */
function putFile(
  url: string,
  file: File,
  contentType: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };

    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
        return;
      }
      reject(new PhotoUploadError(photoFailureMessage(request.status, request.responseText), request.status));
    };
    request.onerror = () => reject(new PhotoUploadError(photoFailureMessage(0), 0));
    request.send(file);
  });
}

/**
 * Upload one photo to a listing that already exists. Throws PhotoUploadError with a message that can
 * be shown as it is; the caller decides whether that leaves the listing published without it.
 */
export async function uploadListingPhoto(
  listingId: string,
  file: File,
  sortOrder: number,
  onProgress: (percent: number) => void = () => {},
  // The same three steps, on the console's own paths: an administrator uploads a photo for a
  // listing that is not theirs, and the moderation routes are the ones that allow that.
  basePath: string = `/api/listings/${listingId}`,
): Promise<UploadedPhoto> {
  const contentType = file.type || "image/jpeg";

  let ticket: PresignResponse;
  try {
    ticket = await apiMutate<PresignResponse>(`${basePath}/photos/presign`, "POST", {
      contentType,
      sizeBytes: file.size,
    });
  } catch (cause) {
    const status = statusOf(cause);
    throw new PhotoUploadError(
      photoFailureMessage(status, cause instanceof Error ? cause.message : null),
      status,
    );
  }

  await putFile(ticket.uploadUrl, file, contentType, onProgress);

  try {
    return await apiMutate<UploadedPhoto>(`${basePath}/photos`, "POST", {
      objectKey: ticket.objectKey,
      sortOrder,
    });
  } catch (cause) {
    const status = statusOf(cause);
    throw new PhotoUploadError(
      photoFailureMessage(status, cause instanceof Error ? cause.message : null),
      status,
    );
  }
}

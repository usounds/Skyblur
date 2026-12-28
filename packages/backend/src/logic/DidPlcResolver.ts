import { readResponseText } from '@skyblur/shared/boundedBody';
import type {
  DIDDocument,
  DIDResolutionOptions,
  ParsedDID,
  DIDResolver,
  Resolvable,
  DIDResolutionResult,
} from 'did-resolver';
import { isValidPlcDid } from '@/logic/didValidation';

const DID_FETCH_TIMEOUT_MS = 5_000;
const DID_MAX_BYTES = 64 * 1024;

export { isValidPlcDid };

export function getResolver() {
  const plcResolver: DIDResolver = async (
    did: string,
    _parsed: ParsedDID,
    _resolver: Resolvable,
    _options: DIDResolutionOptions
  ): Promise<DIDResolutionResult> => {
    if (!isValidPlcDid(did)) {
      return {
        didResolutionMetadata: { error: 'invalidDid' },
        didDocument: null,
        didDocumentMetadata: {},
      };
    }

    const encodedDid = encodeURIComponent(did);
    const didUrl = `https://plc.directory/${encodedDid}`;
    const signal = AbortSignal.timeout(DID_FETCH_TIMEOUT_MS);

    const response = await fetch(didUrl, {
      method: 'GET',
      redirect: 'manual',
      signal,
      headers: { accept: 'application/did+ld+json, application/did+json, application/json' },
    });

    if (response.status >= 300 && response.status < 400) {
      void response.body?.cancel().catch(() => {});
      return {
        didResolutionMetadata: {
          error: 'resolutionError',
          message: 'DID resolution redirect rejected',
        },
        didDocument: null,
        didDocumentMetadata: {},
      };
    }

    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return {
        didResolutionMetadata: {
          error: 'notFound',
          status: response.status,
        },
        didDocument: null,
        didDocumentMetadata: {},
      };
    }

    const body = await readResponseText(response, DID_MAX_BYTES, signal);
    const didDocument = JSON.parse(body) as DIDDocument;

    if (!didDocument || didDocument.id !== did) {
      return {
        didResolutionMetadata: { error: 'notFound' },
        didDocument: null,
        didDocumentMetadata: {},
      };
    }

    return {
      didResolutionMetadata: {},
      didDocument,
      didDocumentMetadata: {},
    };
  };

  return {
    plc: plcResolver,
  };
}

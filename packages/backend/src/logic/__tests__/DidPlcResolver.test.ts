import { describe, it, expect, vi } from 'vitest';
import { getResolver } from '../DidPlcResolver';

describe('DidPlcResolver', () => {
    it('should resolve a DID using plc.directory', async () => {
        const did = 'did:plc:46djceokmoinn2ysovilvgty';
        const doc = {
            id: did,
            verificationMethod: []
        };

        global.fetch = vi.fn().mockResolvedValue(
            new Response(JSON.stringify(doc), { status: 200 }),
        );

        const resolverMap = getResolver();
        const plcResolver = resolverMap.plc;

        const result = await plcResolver(did, {} as any, {} as any, {});

        expect(global.fetch).toHaveBeenCalledWith(
            'https://plc.directory/did%3Aplc%3A46djceokmoinn2ysovilvgty',
            expect.objectContaining({
                method: 'GET',
                redirect: 'manual',
            }),
        );
        expect(result.didDocument).toEqual(doc);
    });

    it('should return error if fetch fails', async () => {
        global.fetch = vi.fn().mockResolvedValue(new Response('', { status: 404 }));

        const resolverMap = getResolver();
        const plcResolver = resolverMap.plc;

        const result = await plcResolver('did:plc:46djceokmoinn2ysovilvgty', {} as any, {} as any, {});

        expect(result.didResolutionMetadata.error).toBe('notFound');
    });

    it('should reject invalid PLC DIDs before calling fetch', async () => {
        global.fetch = vi.fn();
        const plcResolver = getResolver().plc;

        const result = await plcResolver('did:plc:../evil', {} as any, {} as any, {});

        expect(result.didResolutionMetadata.error).toBe('invalidDid');
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should reject redirects from plc.directory without following them', async () => {
        global.fetch = vi.fn().mockResolvedValue(
            new Response('', { status: 302, headers: { location: 'https://169.254.169.254/' } }),
        );
        const plcResolver = getResolver().plc;

        const result = await plcResolver('did:plc:46djceokmoinn2ysovilvgty', {} as any, {} as any, {});

        expect(result.didResolutionMetadata.error).toBe('resolutionError');
    });

    it('should reject mismatched DID documents', async () => {
        global.fetch = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ id: 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa' }), { status: 200 }),
        );
        const plcResolver = getResolver().plc;

        const result = await plcResolver('did:plc:46djceokmoinn2ysovilvgty', {} as any, {} as any, {});

        expect(result.didResolutionMetadata.error).toBe('notFound');
        expect(result.didDocument).toBeNull();
    });
});

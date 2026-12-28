import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { handle } from '../decryptByCid';
import * as CryptHandler from '@/logic/CryptHandler';
import * as JWTTokenHandler from '@/logic/JWTTokenHandler';

vi.mock('@/logic/CryptHandler');
vi.mock('@/logic/JWTTokenHandler');

describe('decryptByCid API', () => {
    let mockFetch: any;
    let mockDOFetch: any;
    let mockDONamespace: any;

    beforeEach(() => {
        vi.resetAllMocks();
        mockFetch = vi.fn();
        global.fetch = mockFetch;
        // @ts-ignore
        JWTTokenHandler.fetchServiceEndpoint.mockRejectedValue(new Error('Resolver unavailable'));

        mockDOFetch = vi.fn();
        mockDONamespace = {
            idFromName: vi.fn().mockReturnValue('do-id'),
            get: vi.fn().mockReturnValue({ fetch: mockDOFetch })
        };
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    const createCtx = (body: any) => {
        return {
            req: {
                json: vi.fn().mockResolvedValue(body)
            },
            json: vi.fn(),
            env: {
                SKYBLUR_DO: mockDONamespace
            },
            executionCtx: {
                waitUntil: vi.fn()
            }
        } as any;
    };


    it('should decrypt content if all params present (skip resolution)', async () => {
        const c = createCtx({
            pds: 'https://pds.example.com',
            repo: 'did:example:123',
            cid: 'bafy...',
            password: 'pass'
        });

        // @ts-ignore
        CryptHandler.getDecrypt.mockResolvedValue({ text: 'Decrypted', additional: 'Info' });

        await handle(c);

        expect(CryptHandler.getDecrypt).toHaveBeenCalledWith(
            'https://pds.example.com',
            'did:example:123',
            'bafy...',
            'pass'
        );
        expect(c.json).toHaveBeenCalledWith({ text: 'Decrypted', additional: 'Info' });
        expect(mockDONamespace.get).not.toHaveBeenCalled();
    });

    it('should resolve PDS from DO cache', async () => {
        const c = createCtx({
            repo: 'did:plc:123',
            cid: 'bafy...',
            password: 'pass'
        });

        // Mock DO Cache Hit
        mockDOFetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                service: [{ type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://cached.pds' }]
            })
        });

        // @ts-ignore
        CryptHandler.getDecrypt.mockResolvedValue({ text: 'Decrypted' });

        await handle(c);

        expect(mockDONamespace.get).toHaveBeenCalled();
        expect(CryptHandler.getDecrypt).toHaveBeenCalledWith(
            'https://cached.pds',
            'did:plc:123',
            expect.anything(),
            expect.anything()
        );
    });

    it('should resolve PDS from PLC directory if cache miss', async () => {
        const c = createCtx({
            repo: 'did:plc:123',
            cid: 'bafy...',
            password: 'pass'
        });

        // Mock DO Cache Miss
        mockDOFetch.mockResolvedValue({ ok: false });

        // Mock PLC Fetch
        mockFetch.mockResolvedValue({
            ok: true,
            json: async () => ({
                service: [{ type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://plc.pds' }]
            })
        });

        // @ts-ignore
        CryptHandler.getDecrypt.mockResolvedValue({ text: 'Decrypted' });

        await handle(c);

        expect(mockFetch).toHaveBeenCalledWith(expect.stringContaining('plc.directory'));
        expect(c.executionCtx.waitUntil).toHaveBeenCalled(); // Should cache result
        expect(CryptHandler.getDecrypt).toHaveBeenCalledWith(
            'https://plc.pds',
            'did:plc:123',
            expect.anything(),
            expect.anything()
        );
    });

    it('should resolve PDS from DID resolver when cache and PLC fallback miss', async () => {
        const c = createCtx({
            repo: 'did:web:example.com',
            cid: 'bafy...',
            password: 'pass'
        });

        mockDOFetch.mockResolvedValue({ ok: false });
        // @ts-ignore
        JWTTokenHandler.fetchServiceEndpoint.mockResolvedValue('https://resolver.pds');
        // @ts-ignore
        CryptHandler.getDecrypt.mockResolvedValue({ text: 'Decrypted' });

        await handle(c);

        expect(JWTTokenHandler.fetchServiceEndpoint).toHaveBeenCalledWith('did:web:example.com');
        expect(CryptHandler.getDecrypt).toHaveBeenCalledWith(
            'https://resolver.pds',
            'did:web:example.com',
            expect.anything(),
            expect.anything()
        );
    });

    it('should fail if PDS cannot be resolved', async () => {
        const c = createCtx({
            repo: 'did:plc:123',
            cid: 'bafy...',
            password: 'pass'
        });

        // Mock DO Cache Miss
        mockDOFetch.mockResolvedValue({ ok: false });
        // Mock PLC Fail
        mockFetch.mockResolvedValue({ ok: false });

        await handle(c);

        expect(c.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('pds is required') }), 500);
    });

    it('should fail if PDS is missing', async () => {
        const c = createCtx({});
        await handle(c);
        expect(c.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('pds is required') }), 500);
    });

    it('should fail if repo is missing', async () => {
        const c = createCtx({ pds: 'https://pds' });
        await handle(c);
        expect(c.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('repo is required') }), 500);
    });

    it('should fail if cid is missing', async () => {
        const c = createCtx({ pds: 'https://pds', repo: 'did:repo' });
        await handle(c);
        expect(c.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('cid is required') }), 500);
    });

    it('should fail if password is missing', async () => {
        const c = createCtx({ pds: 'https://pds', repo: 'did:repo', cid: 'cid' });
        await handle(c);
        expect(c.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('password is required') }), 500);
    });

    it('should handle exception during PDS resolution gracefully', async () => {
        const c = createCtx({
            repo: 'did:plc:123',
            cid: 'bafy...',
            password: 'pass'
        });

        // Mock DO Fetch to throw
        mockDOFetch.mockRejectedValue(new Error('DO Error'));
        global.fetch = vi.fn().mockResolvedValue({ ok: false });

        await handle(c);

        // Should fall through and fail because PDS is not resolved
        expect(c.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('pds is required') }), 500);
    });

    it('should return 403 if decryption fails', async () => {
        const c = createCtx({
            pds: 'https://pds',
            repo: 'did',
            cid: 'cid',
            password: 'pass'
        });

        // @ts-ignore
        CryptHandler.getDecrypt.mockRejectedValue(new Error('Decrypt error'));

        await handle(c);
        expect(c.json).toHaveBeenCalledWith({ message: 'Decrypt failed.' }, 403);

        vi.mocked(CryptHandler.getDecrypt).mockRejectedValue(new CryptHandler.BlobFetchError());
        await handle(c);
        expect(c.json).toHaveBeenCalledWith({ message: 'Cannot fetch encrypted content.' }, 502);
    });

    it('should skip cache if DO stub is missing', async () => {
        const c = createCtx({
            repo: 'did:plc:123',
            cid: 'bafy...',
            password: 'pass'
        });

        // Mock DO namespace missing
        c.env.SKYBLUR_DO = null;

        global.fetch = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ service: [] })
        });

        await handle(c);

        expect(global.fetch).toHaveBeenCalled();
        // Since DO is null, it shouldn't try to get stub
    });
});

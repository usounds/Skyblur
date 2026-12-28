import { describe, it, expect, vi, afterEach } from 'vitest';
import {
    verifyJWT,
    fetchDidDocument,
    fetchServiceEndpoint,
    resolverInstance,
    guardedWebDidFetch,
    isValidWebDid,
    createCachedResolver,
} from '../JWTTokenHandler';
import * as didJWT from 'did-jwt';

// Mock dependecies
vi.mock('did-jwt');

describe('JWTTokenHandler', () => {
    describe('verifyJWT', () => {
        it('should verify a valid JWT', async () => {
            const mockVerify = vi.spyOn(didJWT, 'verifyJWT').mockResolvedValue({
                payload: { iss: 'did:example:123', aud: 'did:web:api' },
                didResolutionResult: {},
                issuer: 'did:example:123',
                signer: {},
                jwt: 'valid.token.here'
            } as any);

            const authHeader = 'Bearer valid.token.here';
            const audience = 'did:web:api';

            const result = await verifyJWT(authHeader, audience);

            expect(mockVerify).toHaveBeenCalledWith('valid.token.here', expect.objectContaining({
                audience: 'did:web:api'
            }));
            expect(result.payload.iss).toBe('did:example:123');
        });
    });

    describe('DID Resolution (Mocked)', () => {
        const mockDid = 'did:example:123';
        const mockDoc = { id: mockDid, service: [] };

        it('should resolve a mocked DID correctly', async () => {
            // The local test resolver has been removed for security.
            // Use mocks for testing DID resolution.
            vi.restoreAllMocks();

            const mockDoc = {
                id: 'did:example:test',
                verificationMethod: [{
                    id: 'did:example:test#key-1',
                    type: 'JsonWebKey2020',
                    controller: 'did:example:test',
                    publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'test', y: 'test' }
                }],
                authentication: ['did:example:test#key-1']
            };

            const spy = vi.spyOn(resolverInstance, 'resolve').mockResolvedValue({
                didDocument: mockDoc,
                didDocumentMetadata: {},
                didResolutionMetadata: {}
            });

            const result = await resolverInstance.resolve('did:example:test');
            expect(result.didDocument?.id).toBe('did:example:test');
            expect(result.didDocument?.verificationMethod?.[0].id).toBe('did:example:test#key-1');
            spy.mockRestore();
        });

        it('should return notFound for unknown DIDs', async () => {
            vi.restoreAllMocks();

            const spy = vi.spyOn(resolverInstance, 'resolve').mockResolvedValue({
                didResolutionMetadata: { error: 'notFound' },
                didDocument: null,
                didDocumentMetadata: {}
            });

            const result = await resolverInstance.resolve('did:unknown:other');
            expect(result.didResolutionMetadata.error).toBe('notFound');
            spy.mockRestore();
        });

        it('fetchDidDocument should return document if resolved', async () => {
            // Mock resolverInstance.resolve
            const spy = vi.spyOn(resolverInstance, 'resolve').mockResolvedValue({
                didDocument: mockDoc,
                didDocumentMetadata: {},
                didResolutionMetadata: {}
            });

            const doc = await fetchDidDocument(mockDid);
            expect(doc).toEqual(mockDoc);
            spy.mockRestore();
        });

        it('fetchDidDocument should throw if resolution fails', async () => {
            const spy = vi.spyOn(resolverInstance, 'resolve').mockResolvedValue({
                didDocument: null,
                didDocumentMetadata: {},
                didResolutionMetadata: { error: 'notFound' }
            });

            await expect(fetchDidDocument('did:fail')).rejects.toThrow('Failed to resolve DID');
            spy.mockRestore();
        });
    });

    describe('fetchServiceEndpoint', () => {
        const mockDid = 'did:example:123';

        it('should return service endpoint strings', async () => {
            const spy = vi.spyOn(resolverInstance, 'resolve').mockResolvedValue({
                didDocument: {
                    id: mockDid,
                    service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: 'https://pds' }]
                },
                didDocumentMetadata: {},
                didResolutionMetadata: {}
            });

            const endpoint = await fetchServiceEndpoint(mockDid);
            expect(endpoint).toBe('https://pds');
            spy.mockRestore();
        });

        it('should throw if #atproto_pds service not found', async () => {
            const spy = vi.spyOn(resolverInstance, 'resolve').mockResolvedValue({
                didDocument: {
                    id: mockDid,
                    service: [{ id: '#other', type: 'Other', serviceEndpoint: 'https://other' }]
                },
                didDocumentMetadata: {},
                didResolutionMetadata: {}
            });

            await expect(fetchServiceEndpoint(mockDid)).rejects.toThrow('Service #atproto_pds not found');
            spy.mockRestore();
        });
    });

    describe('SSRF protection on DID resolution', () => {
        afterEach(() => {
            vi.restoreAllMocks();
        });

        function makeUnverifiedJwt(iss: string): string {
            const encode = (obj: unknown) =>
                btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            return `${encode({ alg: 'ES256', typ: 'JWT' })}.${encode({ iss, aud: 'did:web:api.skyblur.uk' })}.sig`;
        }

        it('validates public did:web identifiers and blocks private/IP/port/traversal hosts', () => {
            expect(isValidWebDid('did:web:example.com')).toBe(true);
            expect(isValidWebDid('did:web:example.com:users:alice')).toBe(true);
            expect(isValidWebDid('did:plc:46djceokmoinn2ysovilvgty')).toBe(false);
            expect(isValidWebDid('did:web:%ZZ')).toBe(false);
            expect(isValidWebDid('did:web:127.0.0.1')).toBe(false);
            expect(isValidWebDid('did:web:169.254.169.254')).toBe(false);
            expect(isValidWebDid('did:web:127.1')).toBe(false);
            expect(isValidWebDid('did:web:%5B%3A%3A1%5D')).toBe(false);
            expect(isValidWebDid('did:web:localhost')).toBe(false);
            expect(isValidWebDid('did:web:service.internal')).toBe(false);
            expect(isValidWebDid('did:web:example.com%3A8080')).toBe(false);
            expect(isValidWebDid('did:web:example.com:%2e%2e:admin')).toBe(false);
        });

        it('blocks unsafe did:web URLs and redirects in guardedWebDidFetch', async () => {
            const doc = { id: 'did:web:example.com:users:alice' };
            const fetchSpy = vi.spyOn(globalThis, 'fetch')
                .mockResolvedValueOnce(new Response('', { status: 302, headers: { location: 'https://169.254.169.254/' } }))
                .mockResolvedValueOnce(new Response(JSON.stringify(doc), { status: 200 }));

            await expect(guardedWebDidFetch('https://127.0.0.1/.well-known/did.json', {})).rejects.toThrow('Unsafe did:web');
            await expect(guardedWebDidFetch('https://169.254.169.254/.well-known/did.json', {})).rejects.toThrow('Unsafe did:web');
            await expect(guardedWebDidFetch('https://example.com:8443/.well-known/did.json', {})).rejects.toThrow('Unsafe did:web');
            await expect(guardedWebDidFetch('http://example.com/.well-known/did.json', {})).rejects.toThrow('Unsafe did:web');
            await expect(guardedWebDidFetch('https://example.com/../secret/did.json', {})).rejects.toThrow('Unsafe did:web');
            await expect(guardedWebDidFetch('https://example.com/users/alice/other.json', {})).rejects.toThrow('Unsafe did:web path');
            await expect(guardedWebDidFetch('https://example.com/did.json', {})).rejects.toThrow('Unsafe did:web path');
            expect(fetchSpy).not.toHaveBeenCalled();

            await expect(guardedWebDidFetch('https://example.com/.well-known/did.json', {})).rejects.toThrow('redirect');
            expect(fetchSpy).toHaveBeenCalledWith(
                'https://example.com/.well-known/did.json',
                expect.objectContaining({ method: 'GET', redirect: 'manual' }),
            );

            const okRes = await guardedWebDidFetch('https://example.com/users/alice/did.json', {});
            expect(okRes.status).toBe(200);
            expect(await okRes.json()).toEqual(doc);
        });

        it('rejects JWTs with unsafe or unsupported issuer DIDs before invoking didJWT.verifyJWT', async () => {
            const mockVerify = vi.spyOn(didJWT, 'verifyJWT').mockResolvedValue({ payload: { iss: 'ok' } } as any);

            await expect(verifyJWT(`Bearer ${makeUnverifiedJwt('did:web:169.254.169.254')}`, 'did:web:api.skyblur.uk'))
                .rejects.toThrow('Unsafe JWT issuer web DID');
            await expect(verifyJWT(`Bearer ${makeUnverifiedJwt('did:plc:invalid')}`, 'did:web:api.skyblur.uk'))
                .rejects.toThrow('Invalid JWT issuer PLC DID');
            await expect(verifyJWT(`Bearer ${makeUnverifiedJwt('did:key:z6Mkexample')}`, 'did:web:api.skyblur.uk'))
                .rejects.toThrow('Unsupported JWT issuer DID');
            expect(mockVerify).not.toHaveBeenCalled();

            await verifyJWT(`Bearer ${makeUnverifiedJwt('did:plc:46djceokmoinn2ysovilvgty')}`, 'did:web:api.skyblur.uk');
            await verifyJWT(`Bearer ${makeUnverifiedJwt('did:web:example.com')}`, 'did:web:api.skyblur.uk');
            expect(mockVerify).toHaveBeenCalledTimes(2);
        });

        it('rejects unsafe did:web targets in createCachedResolver before touching DO cache', async () => {
            const stubFetch = vi.fn();
            const env = {
                SKYBLUR_DO: {
                    idFromName: vi.fn().mockReturnValue('id'),
                    get: vi.fn().mockReturnValue({ fetch: stubFetch }),
                },
            } as any;
            const resolver = createCachedResolver(env, true);
            const result = await resolver.resolve('did:web:127.0.0.1');

            expect(result.didDocument).toBeNull();
            expect(result.didResolutionMetadata.error).toBe('invalidDid');
            expect(stubFetch).not.toHaveBeenCalled();
        });
    });
});

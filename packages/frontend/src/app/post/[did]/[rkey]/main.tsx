"use client"
import { Avatar } from "@/components/Avatar";
import Loading from "@/components/Loading";
import PostLoading, { AvatarLoading, PostBodyLoading } from "@/components/PostLoading";
import PostTextWithBold from "@/components/PostTextWithBold";
import Reaction from "@/components/Reaction";
import { UkSkyblurPost, UkSkyblurPostDecryptByCid } from '@/lexicon/UkSkyblur';
import { getPreference } from "@/logic/HandleBluesky";
import { formatDateToLocale } from "@/logic/LocaledDatetime";
import { isRestrictedVisibility as isRestrictedVisibilityScope } from "@/logic/listVisibility";
import { useLocale } from "@/state/Locale";
import { useXrpcAgentStore } from "@/state/XrpcAgent";
import { SKYBLUR_POST_COLLECTION, VISIBILITY_LOGIN, VISIBILITY_PASSWORD, VISIBILITY_PUBLIC, VISIBILITY_FOLLOWERS, VISIBILITY_FOLLOWING, VISIBILITY_MUTUAL, VISIBILITY_LIST } from '@/types/types';
import { AppBskyActorDefs } from '@atcute/bluesky';
import { ActorIdentifier, ResourceUri } from '@atcute/lexicons/syntax';
import { Button, Divider, Group, Input } from '@mantine/core';
import { notifications, notificationsStore } from '@mantine/notifications';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useRef, useState } from "react";
import { Globe, Handshake, List, LockKeyhole, LogIn, ShieldQuestion, UserCheck, Users, X } from 'lucide-react';
import { BlueskyIcon } from '@/components/Icons';
import classes from './PostPage.module.css';

export const PostPage = () => {
    const params = useParams();
    /* istanbul ignore next -- Next.js single dynamic segments are strings in this route. */
    const rawDid = Array.isArray(params?.did) ? params?.did[0] : params?.did;
    /* istanbul ignore next -- Next.js single dynamic segments are strings in this route. */
    const rawRkey = Array.isArray(params?.rkey) ? params?.rkey[0] : params?.rkey;
    const did = decodeURIComponent(rawDid || '');
    const rkey = decodeURIComponent(rawRkey || '');

    const [isLoading, setIsLoading] = useState<boolean>(true)
    const [isMyPage, setIsMyPage] = useState<boolean>(false)
    const [postText, setPostText] = useState<string>('')
    const [addText, setAddText] = useState("");
    const [bskyUrl, setBskyUrl] = useState("");
    const [postAtUri, setPostAtUri] = useState("");
    const [postDate, setPostDate] = useState<string>('')
    const [errorMessage, setErrorMessage] = useState<string>('')
    const [userProf, setUserProf] = useState<AppBskyActorDefs.ProfileViewDetailed>()
    const { localeData: locale } = useLocale();
    const apiAgent = useXrpcAgentStore((state) => state.publicAgent);
    const apiProxyAgent = useXrpcAgentStore((state) => state.apiProxyAgent);
    const [encryptKey, setEncryptKey] = useState("");
    const [encryptCid, setEncryptCid] = useState('')
    const [isDecrypt, setIsDecrypt] = useState<boolean>(false)
    const [isDecrypting, setIsDecrypting] = useState<boolean>(false)

    const [isMounted, setIsMounted] = useState(false);
    const loginDid = useXrpcAgentStore((state) => state.did);
    const isSessionChecked = useXrpcAgentStore((state) => state.isSessionChecked);
    const setIsLoginModalOpened = useXrpcAgentStore((state) => state.setIsLoginModalOpened);
    const [visibility, setVisibility] = useState<string>('');
    const [debugStatus, setDebugStatus] = useState<string>('Idle');
    const [isRestrictedFetchDone, setIsRestrictedFetchDone] = useState<boolean>(false);
    const [authenticatedFetchCompletedKey, setAuthenticatedFetchCompletedKey] = useState('');
    const [initialFetchCompletedKey, setInitialFetchCompletedKey] = useState('');
    const postFetchRequestIdRef = useRef(0);
    const authenticatedRefetchKeyRef = useRef('');
    const restrictedNotificationKeyRef = useRef('');
    const restrictedAuthNotificationHasOutcomeRef = useRef(false);

    const aturi = 'at://' + did + "/" + SKYBLUR_POST_COLLECTION + "/" + rkey
    const bskyPostAtUri = 'at://' + did + "/app.bsky.feed.post/" + rkey
    const restrictedAuthNotificationId = `post-restricted-auth-fetch-${rkey}`;



    const showUnlockError = (status?: number) => {
        notifications.show({
            id: `post-unlock-${rkey}`,
            title: 'Error',
            message: status === 403 ? locale.DeleteList_DecryptErrorMessage : locale.DeleteList_EncryptedFetchFailed,
            color: 'red',
            icon: <X />
        });
    };

    const getPostData = async (passwordArg?: string, useAuthenticatedSession = false) => {
        /* istanbul ignore next -- The route cannot render without both dynamic segments. */
        if (!did || !rkey) return;

        const requestId = postFetchRequestIdRef.current + 1;
        postFetchRequestIdRef.current = requestId;
        console.log(`[PostPage] getPostData called for ${aturi}, pass=${!!passwordArg}`);
        if (!passwordArg) {
            restrictedAuthNotificationHasOutcomeRef.current = false;
        }
        if (!useAuthenticatedSession && !passwordArg) {
            setIsLoading(true);
            setErrorMessage('');
            setIsRestrictedFetchDone(false);
        }

        try {
            // Ensure we have PDS URL
            let repo = did;
            repo = repo.replace(/%3A/g, ':');

            const input = {
                uri: aturi as ResourceUri,
                password: passwordArg || ''
            };
            const res = useAuthenticatedSession
                ? await apiProxyAgent.post('uk.skyblur.post.getPost', { input })
                : await (async () => {
                    const response = await fetch('/xrpc/uk.skyblur.post.getPost', {
                        method: 'POST',
                        credentials: 'omit',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(input),
                    });
                    const data = await response.json();
                    return { ok: response.ok, status: response.status, data };
                })();

            console.log("[PostPage] getPost response:", res.status);
            if (postFetchRequestIdRef.current !== requestId) return;

            if (res.ok && res.data) {
                const data = res.data as {
                    text: string,
                    additional: string,
                    message?: string,
                    errorCode?: string,
                    createdAt?: string,
                    visibility?: string,
                    encryptCid?: string,
                    listUri?: string
                };

                // Set Metadata
                if (data.createdAt) setPostDate(formatDateToLocale(data.createdAt));
                if (data.visibility) setVisibility(data.visibility);

                // Construct Bluesky URL (Approximate)
                const convertedUri = `https://bsky.app/profile/${did}/post/${rkey}`;
                setBskyUrl(convertedUri);
                setPostAtUri(bskyPostAtUri);

                // Handle Content
                if (useAuthenticatedSession) {
                    notifications.hide(`post-restricted-AuthRequired-${rkey}`);
                    restrictedNotificationKeyRef.current = '';
                }
                if (!data.errorCode) {
                    setPostText(data.text);
                    setAddText(data.additional || '');
                    setDebugStatus(`Success. Text len: ${data.text.length}`);

                    // If we successfully got content with password, unlock logic
                    if (passwordArg) {
                        setIsDecrypt(true);
                        setEncryptKey("");
                        authenticatedRefetchKeyRef.current = `${did}/${rkey}/${loginDid}`;
                    }
                } else {
                    // It's masked or error
                    // We still set text/additional if provided (e.g. masked '○')
                    setPostText(data.text);
                    setAddText(data.additional || '');

                    // Handle Error Code
                    const code = data.errorCode;
                    let errorMsg = '';

                    if (code === 'NotFollower') {
                        errorMsg = locale.Post_Restricted_NotAuthorized_Followers;
                    } else if (code === 'NotFollowing') {
                        errorMsg = locale.Post_Restricted_NotAuthorized_Following;
                    } else if (code === 'NotMutual') {
                        errorMsg = locale.Post_Restricted_NotAuthorized_Mutual;
                    } else if (['NotListMember', 'ListUriMissing', 'InvalidListUri'].includes(code)) {
                        errorMsg = locale.Post_Restricted_NotAuthorized_List;
                    } else if (code === 'ListMembershipCheckFailed') {
                        errorMsg = locale.Post_Restricted_ListCheckFailed;
                    } else if (code === 'AuthRequired') {
                        // The anonymous probe determines visibility before OAuth restoration completes.
                        // Do not surface a transient login error until the session state is final.
                        errorMsg = isSessionChecked && (!loginDid || useAuthenticatedSession)
                            ? locale.Post_Restricted_LoginRequired
                            : '';
                    } else if (code === 'ContentMissing') {
                        errorMsg = locale.Post_Restricted_ContentMissing;
                    } else if (code === 'PasswordRequired') {
                        // Password required logic
                        if (data.encryptCid) {
                            setEncryptCid(data.encryptCid);
                            setIsDecrypt(false);
                        }
                        // Don't show error notification, UI will show password input
                    } else {
                        // NotAuthorized or other
                        errorMsg = locale.Post_Restricted_NotAuthorized;
                        if (data.message && !errorMsg) errorMsg = data.message;
                    }

                    if (errorMsg) {
                        const notificationKey = `${aturi}:${code}:${errorMsg}`;
                        if (restrictedNotificationKeyRef.current === notificationKey) {
                            return;
                        }
                        restrictedNotificationKeyRef.current = notificationKey;
                        if (!passwordArg) {
                            restrictedAuthNotificationHasOutcomeRef.current = true;
                            notifications.updateState(notificationsStore, (currentNotifications) => [
                                ...currentNotifications.filter(({ id }) => id !== restrictedAuthNotificationId),
                                {
                                    id: restrictedAuthNotificationId,
                                    title: 'Error',
                                    message: errorMsg,
                                    color: 'red',
                                    icon: <X />,
                                    loading: false,
                                    autoClose: 10000,
                                    withCloseButton: true,
                                },
                            ]);
                        } else {
                            notifications.show({
                                id: `post-restricted-${code}-${rkey}`,
                                title: 'Error',
                                message: errorMsg,
                                color: 'red',
                                icon: <X />,
                                autoClose: 10000,
                            });
                        }
                    }
                }

            } else if (passwordArg) {
                showUnlockError(res.status);
            } else {
                setErrorMessage('Get Post Failed.');
            }

        } catch (e) {
            if (postFetchRequestIdRef.current !== requestId) return;
            if (passwordArg) return showUnlockError();
            console.error("Failed to fetch post", e);
            setErrorMessage(String(e));
        } finally {
            if (postFetchRequestIdRef.current === requestId) {
                if (passwordArg) setIsDecrypting(false);
                setIsLoading(false);
                setIsRestrictedFetchDone(true);
                if (useAuthenticatedSession) {
                    setAuthenticatedFetchCompletedKey(`${did}/${rkey}/${loginDid}`);
                }
                if (!useAuthenticatedSession) {
                    setInitialFetchCompletedKey(`${did}/${rkey}`);
                }
            }
        }
    };

    useEffect(() => {
        const fetchProfile = async () => {
            /* istanbul ignore next -- The route cannot render without the did segment. */
            if (!did) return;
            // Ensure we have PDS URL (if needed for other things, but here just for repo ID)
            /* istanbul ignore next -- did is a normalized string for this route. */
            let repo = Array.isArray(did) ? did[0] : did;
            repo = repo.replace(/%3A/g, ':');

            try {
                const profilePromise = apiAgent.get('app.bsky.actor.getProfile', {
                    params: { actor: repo as ActorIdentifier },
                });
                const preferencePromise = getPreferenceProcess(repo);

                const [userProfileResponse, _] = await Promise.all([profilePromise, preferencePromise]);

                if (userProfileResponse.ok) {
                    setUserProf(userProfileResponse.data);
                }

            } catch (e) {
                console.warn("Failed to fetch profile", e);
            }
        };

        if (did) {
            void fetchProfile();
        }
    }, [apiAgent, did]);

    useEffect(() => {
        setIsMounted(true);
        if (!did || !rkey) return;

        const initialFetchTimer = setTimeout(() => {
            void getPostData();
        }, 0);

        return () => clearTimeout(initialFetchTimer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [did, rkey]);

    useEffect(() => {
        if (!did || !rkey || !isSessionChecked || !loginDid || !isRestrictedFetchDone) return;
        if (initialFetchCompletedKey !== `${did}/${rkey}`) return;
        const requiresAuthenticatedRefetch = visibility === VISIBILITY_LOGIN
            || isRestrictedVisibilityScope(visibility)
            || visibility === 'UNKNOWN'
            || (!visibility && /^(?:[○◯]+|\*+)$/.test(postText.trim()));
        if (!requiresAuthenticatedRefetch) return;
        if (isDecrypt || encryptKey || encryptCid) return;

        const refetchKey = `${did}/${rkey}/${loginDid}`;
        if (authenticatedRefetchKeyRef.current === refetchKey) return;
        authenticatedRefetchKeyRef.current = refetchKey;

        void getPostData(undefined, true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [did, rkey, isSessionChecked, loginDid, isRestrictedFetchDone, initialFetchCompletedKey, visibility, postText, isDecrypt, encryptKey, encryptCid]);

    const isRestrictedVisibility = isRestrictedVisibilityScope(visibility) || visibility === 'UNKNOWN';
    const isMaskedText = /^(?:[○◯]+|\*+)$/.test(postText.trim());
    const isRestrictedTarget = isRestrictedVisibility || (isMaskedText && !visibility);
    const authenticatedFetchKey = loginDid ? `${did}/${rkey}/${loginDid}` : '';
    const isWaitingForRestrictedAuth = isRestrictedTarget
        && (!isSessionChecked || (!!loginDid && authenticatedFetchCompletedKey !== authenticatedFetchKey));
    const isAuthCheckPending = isLoading || isWaitingForRestrictedAuth;

    useEffect(() => {
        if (isAuthCheckPending) {
            notifications.show({
                id: restrictedAuthNotificationId,
                title: 'Loading',
                loading: true,
                message: locale.Post_Restricted_FetchingAuth,
                autoClose: false,
                withCloseButton: false,
            });
            return;
        }

        if (!restrictedAuthNotificationHasOutcomeRef.current) {
            notifications.hide(restrictedAuthNotificationId);
        }
    }, [isAuthCheckPending, locale.Post_Restricted_FetchingAuth, restrictedAuthNotificationId]);

    useEffect(() => () => {
        restrictedAuthNotificationHasOutcomeRef.current = false;
        notifications.hide(restrictedAuthNotificationId);
    }, [restrictedAuthNotificationId]);



    async function getPreferenceProcess(repo: string) {
        try {
            const preference = await getPreference(repo)
            if (preference?.myPage.isUseMyPage) setIsMyPage(true)
        } catch (e) {
            console.log(e)

        }
    }

    async function handleDecrypt() {
        if (!encryptKey) {
            notifications.show({
                title: 'Error',
                message: locale.DeleteList_DecryptRequired,
                color: 'red',
                icon: <X />
            });
            return
        }
        notifications.hide(`post-unlock-${rkey}`);
        setIsDecrypting(true)

        // Use Unified getPostData with password
        await getPostData(encryptKey);
    }


    if (!isMounted) {
        return (
            <Loading />
        );
    }

    const isMasked = isMaskedText;
    const shouldShowRestrictedNotice = (visibility === VISIBILITY_LOGIN || isRestrictedVisibilityScope(visibility))
        && isSessionChecked && !loginDid;
    console.log(`PostPage Render: postText='${postText}', isMasked=${isMasked}, isLoading=${isLoading}, isWaitingForRestrictedAuth=${isWaitingForRestrictedAuth}, loginDid=${!!loginDid}, isSessionChecked=${isSessionChecked}`);

    const visibilityKey = visibility || (encryptCid ? VISIBILITY_PASSWORD : VISIBILITY_PUBLIC);
    const visibilityBadge = (() => {
        if (visibilityKey === VISIBILITY_LOGIN) {
            return { label: locale.Visibility_Login, Icon: LogIn, tone: 'login' };
        }
        if (visibilityKey === VISIBILITY_PASSWORD) {
            return { label: locale.Visibility_Password, Icon: LockKeyhole, tone: 'password' };
        }
        if (visibilityKey === VISIBILITY_FOLLOWERS) {
            return { label: locale.CreatePost_VisibilityFollowers, Icon: Users, tone: 'followers' };
        }
        if (visibilityKey === VISIBILITY_FOLLOWING) {
            return { label: locale.CreatePost_VisibilityFollowing, Icon: UserCheck, tone: 'following' };
        }
        if (visibilityKey === VISIBILITY_MUTUAL) {
            return { label: locale.CreatePost_VisibilityMutual, Icon: Handshake, tone: 'mutual' };
        }
        if (visibilityKey === VISIBILITY_LIST) {
            return { label: locale.CreatePost_VisibilityList, Icon: List, tone: 'list' };
        }
        if (visibilityKey === 'UNKNOWN') {
            return { label: locale.CreatePost_NeedLoginTitle, Icon: ShieldQuestion, tone: 'unknown' };
        }
        return { label: locale.Visibility_Public, Icon: Globe, tone: 'public' };
    })();
    const VisibilityIcon = visibilityBadge.Icon;
    const visibilityBadgeElement = (
        <div className={classes.visibilityBadgeWrap}>
            <div
                className={classes.visibilityBadge}
                data-testid="post-visibility-badge"
                data-tone={visibilityBadge.tone}
            >
                <span className={classes.visibilityIcon}>
                    <VisibilityIcon size={15} strokeWidth={2.4} />
                </span>
                <span>{visibilityBadge.label}</span>
            </div>
        </div>
    );

    return (
        <>
            <link rel="alternate" href={aturi} />


            <div className="mx-auto max-w-screen-sm md:mt-6 mt-3 mx-2">
                <div className="mx-auto rounded-lg">
                    {!userProf ? (
                        <div className="mb-2 mx-2">
                            <AvatarLoading />
                        </div>
                    ) : (
                        <div className="mb-2 mx-2" style={{ animation: 'fadeIn 0.6s ease both' }}>
                            <Avatar userProf={userProf} href={isMyPage ? `https://${window.location.hostname}/profile/${userProf.did}` : `https://bsky.app/profile/${userProf.did}`} target={isMyPage ? `` : `_blank`} />
                        </div>
                    )}

                    {isLoading ?
                        <div className="" data-testid="post-initial-loading">
                            <PostBodyLoading />
                        </div>
                        : isWaitingForRestrictedAuth ?
                            <div className="p-2 mx-2 max-w-screen-sm">
                                {visibilityBadgeElement}
                                <div data-testid="post-body-loading">
                                    <PostBodyLoading />
                                </div>
                            </div>
                        :
                        <>
                            {!errorMessage &&
                                <>
                                    {/* DEBUG BANNER - TEMPORARY */}
                                    {/* DEBUG BANNER REMOVED */}

                                    <div className="p-2 mx-2 max-w-screen-sm">
                                        {visibilityBadgeElement}

                                        {shouldShowRestrictedNotice ? (
                                            <div className="flex flex-col items-center justify-center m-4 gap-4">
                                                <div className="text-sm text-gray-500">
                                                    {(visibility === VISIBILITY_LOGIN) && "この投稿を参照するにはログインが必要です。"}
                                                    {(visibility === VISIBILITY_FOLLOWERS) && "この投稿はフォロワー限定です。参照するにはログインが必要です。"}
                                                    {(visibility === VISIBILITY_FOLLOWING) && "この投稿はフォロー中限定です。参照するにはログインが必要です。"}
                                                    {(visibility === VISIBILITY_MUTUAL) && "この投稿は相互フォロー限定です。参照するにはログインが必要です。"}
                                                    {(visibility === VISIBILITY_LIST) && "この投稿はリスト限定です。参照するにはログインが必要です。"}
                                                </div>
                                                <Button
                                                    color="blue"
                                                    size="sm"
                                                    onClick={() => setIsLoginModalOpened(true)}
                                                    leftSection={<BlueskyIcon size={18} />}
                                                >
                                                    {locale.Login_Login}
                                                </Button>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="overflow-hidden break-words">
                                                    {isMasked ? (
                                                        <div
                                                            className="text-lg"
                                                        >
                                                            {postText}
                                                        </div>
                                                    ) : (
                                                        <PostTextWithBold postText={postText} isValidateBrackets={true} isMask={null} />
                                                    )}
                                                </div>
                                                {addText &&
                                                    <div className="">
                                                        <Divider mx='sm' my="sm" />
                                                        <PostTextWithBold postText={addText} isValidateBrackets={false} isMask={null} />
                                                    </div>
                                                }
                                            </>
                                        )}

                                        {(encryptCid && !isDecrypt) &&
                                            <>
                                                <div className="block text-sm text-gray-400 mt-1">この投稿はパスワードが設定されています。伏せた文字と補足を参照するにはパスワードを入力して「解除」してください</div>
                                                <div className="flex flex-row items-center justify-center m-2"> {/* Flexbox with centered alignment */}
                                                    <Group justify="center" gap="sm" mt="xs">
                                                        <Input
                                                            value={encryptKey ?? ""}
                                                            size="xs"
                                                            styles={{
                                                                input: {
                                                                    fontSize: 16,
                                                                },
                                                            }}
                                                            onChange={(e) => setEncryptKey(e.target.value)}
                                                        />
                                                        <Button
                                                            color="blue"
                                                            size="xs"
                                                            onClick={() => handleDecrypt()}
                                                            loading={isDecrypting}
                                                            loaderProps={{ type: 'dots' }}
                                                        >
                                                            {locale.DeleteList_DecryptButton}
                                                        </Button>
                                                    </Group>
                                                </div>
                                            </>
                                        }

                                        <div className="flex justify-between items-center mt-2">
                                            <div className="flex items-center gap-2">
                                                <div className="text-sm text-gray-400 mr-2">{postDate}</div>
                                                <Reaction atUriPost={postAtUri} atUriBlur={aturi} />
                                            </div>
                                            <div className={classes.postActions}>
                                                <a className="text-sm text-gray-500" href={bskyUrl} target="_blank" rel="noopener noreferrer" aria-label="Bluesky">
                                                    <BlueskyIcon size={22} />
                                                </a>
                                            </div>
                                        </div>

                                    </div>

                                    {isMyPage && (
                                        <>
                                            <div className="flex justify-center mt-10">
                                                <Link href={`/profile/${did}`}>
                                                    <Button variant="outline" color="gray">{locale.Post_GoMyPage}</Button>
                                                </Link>
                                            </div>
                                        </>
                                    )
                                    }

                                </>
                            }
                        </>
                    }

                    {errorMessage &&
                        <div className="whitespace-pre-wrap break-words text-red-800">
                            {errorMessage}
                        </div>
                    }
                </div>
            </div >

        </>
    );
};

export default PostPage;

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import {
  Activity,
  ArrowDown,
  Bug,
  Circle,
  CircleDot,
  Folder,
  FolderOpen,
  Github,
  Loader2,
  Menu,
  Moon,
  PanelLeft,
  Plus,
  RefreshCcw,
  Sun,
  X
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ApiRequestError,
  createThread,
  getAuthSession,
  getHealth,
  getHistoryEntry,
  getLiveState,
  getPendingUserInputRequests,
  getRemoteStatus,
  getStreamEvents,
  readThread,
  getTraceStatus,
  interruptThread,
  loginWithPin,
  listCollaborationModes,
  listModels,
  listDebugHistory,
  listThreads,
  logout,
  markTrace,
  replayHistoryEntry,
  sendMessage,
  setCollaborationMode,
  startTrace,
  stopTrace,
  submitUserInput
} from "@/lib/api";
import { useTheme } from "@/hooks/useTheme";
import { ConversationItem } from "@/components/ConversationItem";
import { ChatComposer } from "@/components/ChatComposer";
import { PendingRequestCard } from "@/components/PendingRequestCard";
import { StreamEventCard } from "@/components/StreamEventCard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger
} from "@/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@/components/ui/select";

/* ── Types ─────────────────────────────────────────────────── */
type Health = Awaited<ReturnType<typeof getHealth>>;
type ThreadsResponse = Awaited<ReturnType<typeof listThreads>>;
type ModesResponse = Awaited<ReturnType<typeof listCollaborationModes>>;
type ModelsResponse = Awaited<ReturnType<typeof listModels>>;
type LiveStateResponse = Awaited<ReturnType<typeof getLiveState>>;
type StreamEventsResponse = Awaited<ReturnType<typeof getStreamEvents>>;
type ReadThreadResponse = Awaited<ReturnType<typeof readThread>>;
type TraceStatus = Awaited<ReturnType<typeof getTraceStatus>>;
type HistoryResponse = Awaited<ReturnType<typeof listDebugHistory>>;
type HistoryDetail = Awaited<ReturnType<typeof getHistoryEntry>>;
type AuthSession = Awaited<ReturnType<typeof getAuthSession>>;
type RemoteStatus = Awaited<ReturnType<typeof getRemoteStatus>>;
type PendingRequest = ReturnType<typeof getPendingUserInputRequests>[number];
type Thread = ThreadsResponse["data"][number];
type LiveConnectionState = "connecting" | "connected" | "reconnecting";
type PendingResponseState = {
  threadId: string;
  baselineUpdatedAt: number;
  baselineItemCount: number;
};

/* ── Helpers ────────────────────────────────────────────────── */
function formatDate(value: number | string | null | undefined): string {
  if (typeof value === "number") return new Date(value * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (typeof value === "string") {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return value;
  }
  return "";
}

function threadLabel(thread: Thread): string {
  const text = thread.preview.trim();
  if (!text) return `thread ${thread.id.slice(0, 8)}`;
  return text;
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isAuthError(err: unknown): boolean {
  if (!(err instanceof ApiRequestError)) {
    return false;
  }
  return (
    err.code === "AUTH_REQUIRED" ||
    err.code === "AUTH_INVALID" ||
    err.code === "AUTH_EXPIRED"
  );
}

function isDebugDisabledError(err: unknown): boolean {
  return err instanceof ApiRequestError && err.code === "DEBUG_DISABLED_REMOTE";
}

const DEFAULT_EFFORT_OPTIONS = ["minimal", "low", "medium", "high", "xhigh"] as const;
const INITIAL_VISIBLE_CHAT_ITEMS = 180;
const VISIBLE_CHAT_ITEMS_STEP = 120;
const APP_DEFAULT_VALUE = "__app_default__";
const ASSUMED_APP_DEFAULT_MODEL = "gpt-5.3-codex";
const ASSUMED_APP_DEFAULT_EFFORT = "medium";
const SIDEBAR_COLLAPSED_GROUPS_STORAGE_KEY = "farfield.sidebar.collapsed-groups.v1";

function isPlanModeOption(mode: { mode: string; name: string }): boolean {
  return mode.mode.toLowerCase().includes("plan") || mode.name.toLowerCase().includes("plan");
}

function getConversationStateUpdatedAt(
  state: NonNullable<ReadThreadResponse["thread"]> | null | undefined
): number {
  if (!state || typeof state.updatedAt !== "number") {
    return Number.NEGATIVE_INFINITY;
  }
  return state.updatedAt;
}

function buildModeSignature(modeKey: string, modelId: string, effort: string): string {
  return `${modeKey}|${modelId}|${effort}`;
}

function normalizeNullableModeValue(value: string | null | undefined): string {
  if (typeof value !== "string") {
    return "";
  }
  const normalized = value.trim();
  return normalized.length > 0 ? normalized : "";
}

function normalizeModeSettingValue(
  value: string | null | undefined,
  assumedDefault: string
): string {
  const normalized = normalizeNullableModeValue(value);
  if (!normalized) {
    return "";
  }
  if (normalized === assumedDefault) {
    return "";
  }
  return normalized;
}

function readModeSelectionFromConversationState(state: NonNullable<ReadThreadResponse["thread"]> | null): {
  modeKey: string;
  modelId: string;
  reasoningEffort: string;
} {
  if (!state) {
    return {
      modeKey: "",
      modelId: "",
      reasoningEffort: ""
    };
  }

  if (state.latestCollaborationMode) {
    return {
      modeKey: state.latestCollaborationMode.mode,
      modelId: normalizeModeSettingValue(
        state.latestCollaborationMode.settings.model,
        ASSUMED_APP_DEFAULT_MODEL
      ),
      reasoningEffort: normalizeModeSettingValue(
        state.latestCollaborationMode.settings.reasoning_effort,
        ASSUMED_APP_DEFAULT_EFFORT
      )
    };
  }

  return {
    modeKey: "",
    modelId: normalizeModeSettingValue(state.latestModel, ASSUMED_APP_DEFAULT_MODEL),
    reasoningEffort: normalizeModeSettingValue(state.latestReasoningEffort, ASSUMED_APP_DEFAULT_EFFORT)
  };
}

function basenameFromPath(value: string): string {
  const normalized = value.replaceAll("\\", "/").replace(/\/+$/, "");
  if (!normalized) {
    return value;
  }
  const parts = normalized.split("/").filter((part) => part.length > 0);
  return parts[parts.length - 1] ?? normalized;
}

function readSidebarCollapsedGroupsFromStorage(): Record<string, boolean> {
  if (typeof window === "undefined") {
    return {};
  }
  try {
    const storage = window.localStorage as Partial<Storage> | undefined;
    if (!storage || typeof storage.getItem !== "function") {
      return {};
    }
    const raw = storage.getItem(SIDEBAR_COLLAPSED_GROUPS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const collapsed: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "boolean") {
        collapsed[key] = value;
      }
    }
    return collapsed;
  } catch {
    return {};
  }
}

function writeSidebarCollapsedGroupsToStorage(value: Record<string, boolean>): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const storage = window.localStorage as Partial<Storage> | undefined;
    if (!storage || typeof storage.setItem !== "function") {
      return;
    }
    storage.setItem(SIDEBAR_COLLAPSED_GROUPS_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Ignore storage errors.
  }
}

function parseUiStateFromPath(pathname: string): { threadId: string | null; tab: "chat" | "debug" } {
  const segments = pathname.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) {
    return { threadId: null, tab: "chat" };
  }
  if (segments.length === 1 && segments[0] === "debug") {
    return { threadId: null, tab: "debug" };
  }
  if (segments[0] === "threads" && typeof segments[1] === "string" && segments[1].length > 0) {
    const threadId = decodeURIComponent(segments[1]);
    if (segments[2] === "debug") {
      return { threadId, tab: "debug" };
    }
    return { threadId, tab: "chat" };
  }
  return { threadId: null, tab: "chat" };
}

function buildPathFromUiState(threadId: string | null, tab: "chat" | "debug"): string {
  if (!threadId) {
    return tab === "debug" ? "/debug" : "/";
  }
  if (tab === "debug") {
    return `/threads/${encodeURIComponent(threadId)}/debug`;
  }
  return `/threads/${encodeURIComponent(threadId)}`;
}

function IconBtn({
  onClick,
  disabled,
  title,
  active,
  children
}: {
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  active?: boolean;
  children: React.ReactNode;
}) {
  const buttonNode = (
    <Button
      type="button"
      onClick={onClick}
      disabled={disabled}
      variant="ghost"
      size="icon"
      className={`h-8 w-8 rounded-lg ${
        active
          ? "bg-muted text-foreground hover:bg-muted"
          : "text-muted-foreground hover:text-foreground hover:bg-muted"
      }`}
    >
      {children}
    </Button>
  );

  if (!title) {
    return buttonNode;
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>{buttonNode}</TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  );
}

/* ── Main App ───────────────────────────────────────────────── */
export function App(): React.JSX.Element {
  const { theme, toggle: toggleTheme } = useTheme();
  const initialUiState = useMemo(() => parseUiStateFromPath(window.location.pathname), []);

  /* State */
  const [error, setError] = useState("");
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [remoteStatus, setRemoteStatus] = useState<RemoteStatus | null>(null);
  const [authPin, setAuthPin] = useState("");
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [copiedCommand, setCopiedCommand] = useState("");
  const [health, setHealth] = useState<Health | null>(null);
  const [threads, setThreads] = useState<ThreadsResponse["data"]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(initialUiState.threadId);
  const [liveState, setLiveState] = useState<LiveStateResponse | null>(null);
  const [readThreadState, setReadThreadState] = useState<ReadThreadResponse | null>(null);
  const [streamEvents, setStreamEvents] = useState<StreamEventsResponse["events"]>([]);
  const [modes, setModes] = useState<ModesResponse["data"]>([]);
  const [models, setModels] = useState<ModelsResponse["data"]>([]);
  const [selectedModeKey, setSelectedModeKey] = useState("");
  const [selectedModelId, setSelectedModelId] = useState("");
  const [selectedReasoningEffort, setSelectedReasoningEffort] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [traceStatus, setTraceStatus] = useState<TraceStatus | null>(null);
  const [traceLabel, setTraceLabel] = useState("capture");
  const [traceNote, setTraceNote] = useState("");
  const [history, setHistory] = useState<HistoryResponse["history"]>([]);
  const [selectedHistoryId, setSelectedHistoryId] = useState("");
  const [historyDetail, setHistoryDetail] = useState<HistoryDetail | null>(null);
  const [waitForReplayResponse, setWaitForReplayResponse] = useState(false);
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [answerDraft, setAnswerDraft] = useState<Record<string, { option: string; freeform: string }>>({});

  /* UI state */
  const [activeTab, setActiveTab] = useState<"chat" | "debug">(initialUiState.tab);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState(true);
  const [sseReconnectAttempt, setSseReconnectAttempt] = useState(0);
  const [liveConnectionState, setLiveConnectionState] = useState<LiveConnectionState>("connecting");
  const [pendingResponseState, setPendingResponseState] = useState<PendingResponseState | null>(null);
  const [isChatAtBottom, setIsChatAtBottom] = useState(true);
  const [visibleChatItemLimit, setVisibleChatItemLimit] = useState(INITIAL_VISIBLE_CHAT_ITEMS);
  const [suppressEntryAnimations, setSuppressEntryAnimations] = useState(false);
  const [hasHydratedModeFromLiveState, setHasHydratedModeFromLiveState] = useState(false);
  const [isModeSyncing, setIsModeSyncing] = useState(false);
  const [sidebarCollapsedGroups, setSidebarCollapsedGroups] = useState<Record<string, boolean>>(
    () => readSidebarCollapsedGroupsFromStorage()
  );

  /* Refs */
  const selectedThreadIdRef = useRef<string | null>(null);
  const refreshTimerRef = useRef<number | null>(null);
  const sseReconnectTimerRef = useRef<number | null>(null);
  const coreRefreshIntervalRef = useRef<number | null>(null);
  const selectedThreadPollIntervalRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const chatContentRef = useRef<HTMLDivElement>(null);
  const lastAppliedModeSignatureRef = useRef("");
  const pendingMaterializationThreadIdsRef = useRef<Set<string>>(new Set());

  /* Derived */
  const selectedThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? null,
    [threads, selectedThreadId]
  );
  const groupedThreads = useMemo(() => {
    type Group = {
      key: string;
      label: string;
      projectPath: string | null;
      latestUpdatedAt: number;
      threads: Thread[];
    };
    const groups = new Map<string, Group>();

    for (const thread of threads) {
      const cwd = typeof thread.cwd === "string" && thread.cwd.trim() ? thread.cwd.trim() : null;
      const path = typeof thread.path === "string" && thread.path.trim() ? thread.path.trim() : null;
      const projectPath = cwd ?? path;
      const key = projectPath ? `project:${projectPath}` : "project:unknown";
      const label = projectPath ? basenameFromPath(projectPath) : "Unknown";
      const updatedAt = typeof thread.updatedAt === "number" ? thread.updatedAt : 0;

      const existing = groups.get(key);
      if (existing) {
        existing.threads.push(thread);
        if (updatedAt > existing.latestUpdatedAt) {
          existing.latestUpdatedAt = updatedAt;
        }
      } else {
        groups.set(key, {
          key,
          label,
          projectPath,
          latestUpdatedAt: updatedAt,
          threads: [thread]
        });
      }
    }

    return Array.from(groups.values()).sort((left, right) => right.latestUpdatedAt - left.latestUpdatedAt);
  }, [threads]);
  const conversationState = useMemo(() => {
    const liveConversationState = liveState?.conversationState ?? null;
    const readConversationState = readThreadState?.thread ?? null;
    if (!liveConversationState) return readConversationState;
    if (!readConversationState) return liveConversationState;
    const liveUpdatedAt = getConversationStateUpdatedAt(liveConversationState);
    const readUpdatedAt = getConversationStateUpdatedAt(readConversationState);
    return liveUpdatedAt > readUpdatedAt ? liveConversationState : readConversationState;
  }, [liveState?.conversationState, readThreadState?.thread]);

  const pendingRequests = useMemo(() => {
    if (!conversationState) return [] as PendingRequest[];
    return getPendingUserInputRequests(conversationState);
  }, [conversationState]);

  const activeRequest = useMemo(() => {
    if (!pendingRequests.length) return null;
    if (selectedRequestId === null) return pendingRequests[0];
    return pendingRequests.find((r) => r.id === selectedRequestId) ?? pendingRequests[0];
  }, [pendingRequests, selectedRequestId]);

  const planModeOption = useMemo(
    () => modes.find((mode) => isPlanModeOption(mode)) ?? null,
    [modes]
  );
  const defaultModeOption = useMemo(
    () => modes.find((mode) => !isPlanModeOption(mode)) ?? modes[0] ?? null,
    [modes]
  );
  const isPlanModeEnabled = planModeOption !== null && selectedModeKey === planModeOption.mode;

  const effortOptions = useMemo(() => {
    const vals = new Set<string>(DEFAULT_EFFORT_OPTIONS);
    for (const m of modes) if (m.reasoning_effort) vals.add(m.reasoning_effort);
    const le = conversationState?.latestReasoningEffort;
    if (le) vals.add(le);
    if (selectedReasoningEffort) vals.add(selectedReasoningEffort);
    return Array.from(vals);
  }, [conversationState?.latestReasoningEffort, modes, selectedReasoningEffort]);
  const effortOptionsWithoutAssumedDefault = useMemo(
    () => effortOptions.filter((option) => option !== ASSUMED_APP_DEFAULT_EFFORT),
    [effortOptions]
  );

  const modelOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of models) {
      const label =
        m.displayName && m.displayName !== m.id
          ? `${m.displayName} (${m.id})`
          : m.displayName || m.id;
      map.set(m.id, label);
    }
    const lm = conversationState?.latestModel;
    if (lm && !map.has(lm)) map.set(lm, lm);
    if (selectedModelId && !map.has(selectedModelId)) map.set(selectedModelId, selectedModelId);
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [conversationState?.latestModel, models, selectedModelId]);
  const modelOptionsWithoutAssumedDefault = useMemo(
    () => modelOptions.filter((option) => option.id !== ASSUMED_APP_DEFAULT_MODEL),
    [modelOptions]
  );

  const turns = conversationState?.turns ?? [];
  const conversationItemCount = useMemo(
    () => turns.reduce((count, turn) => count + (turn.items?.length ?? 0), 0),
    [turns]
  );
  const firstVisibleChatItemIndex = Math.max(0, conversationItemCount - visibleChatItemLimit);
  const hasHiddenChatItems = firstVisibleChatItemIndex > 0;
  const visibleTurns = useMemo(() => {
    let globalItemIndex = 0;
    return turns
      .map((turn, ti) => {
        const items = turn.items ?? [];
        const visibleItems: Array<{ item: (typeof items)[number]; itemIndexInTurn: number; globalItemIndex: number }> = [];
        items.forEach((item, itemIndexInTurn) => {
          const itemGlobalIndex = globalItemIndex;
          globalItemIndex += 1;
          if (itemGlobalIndex >= firstVisibleChatItemIndex) {
            visibleItems.push({ item, itemIndexInTurn, globalItemIndex: itemGlobalIndex });
          }
        });
        return { turn, turnIndex: ti, visibleItems };
      })
      .filter((entry) => entry.visibleItems.length > 0);
  }, [firstVisibleChatItemIndex, turns]);
  const lastTurn = turns[turns.length - 1];
  const isGenerating = lastTurn?.status === "in-progress";
  const isWaitingForResponse =
    pendingResponseState !== null &&
    pendingResponseState.threadId === selectedThreadId &&
    !isGenerating;
  const isResponseActive = isGenerating || isWaitingForResponse;
  const commitLabel = health?.state.gitCommit ?? "unknown";
  const allSystemsReady =
    health?.state.appReady === true &&
    health?.state.ipcConnected === true &&
    health?.state.ipcInitialized === true;
  const hasAnySystemFailure =
    health?.state.appReady === false ||
    health?.state.ipcConnected === false ||
    health?.state.ipcInitialized === false;
  const allowEntryLayoutAnimations = !suppressEntryAnimations;
  const requiresAuth = authSession?.requiresAuth ?? false;
  const isAuthenticated = authSession?.authenticated ?? false;
  const debugTabAvailable = authSession?.debugAvailable ?? true;
  const isLocked = authSession !== null && requiresAuth && !isAuthenticated;
  const canAccessCore = authSession !== null && (!requiresAuth || isAuthenticated);
  const tailscaleConnectUrls = useMemo(
    () =>
      (remoteStatus?.tailscaleIps ?? []).map(
        (ip) => `http://${ip}:${String(remoteStatus?.port ?? 4312)}`
      ),
    [remoteStatus?.port, remoteStatus?.tailscaleIps]
  );
  const liveConnectionLabel =
    liveConnectionState === "connected"
      ? "Live connected"
      : liveConnectionState === "reconnecting"
        ? "Live reconnecting"
        : "Live connecting";
  const liveConnectionToneClass =
    liveConnectionState === "connected"
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-amber-600 dark:text-amber-400";

  /* Data loading */
  const handleRequestError = useCallback((err: unknown) => {
    if (isAuthError(err)) {
      setError("Session requires authentication. Enter your PIN to continue.");
      setAuthSession((current) => {
        if (!current) {
          return current;
        }
        return {
          ...current,
          authenticated: false,
          expiresAt: null
        };
      });
      setActiveTab("chat");
      setTraceStatus(null);
      setHistory([]);
      return;
    }

    if (isDebugDisabledError(err)) {
      setError("Debug tab is disabled for remote sessions.");
      setActiveTab("chat");
      setTraceStatus(null);
      setHistory([]);
      return;
    }

    setError(toErrorMessage(err));
  }, []);

  const loadAuthContext = useCallback(async (): Promise<AuthSession> => {
    const [session, remote] = await Promise.all([getAuthSession(), getRemoteStatus()]);
    setAuthSession(session);
    setRemoteStatus(remote);
    return session;
  }, []);

  const loadCoreData = useCallback(async (session: AuthSession) => {
    const [nh, nt, nm, nmo] = await Promise.all([
      getHealth(),
      listThreads({ limit: 80, archived: false, all: true, maxPages: 20 }),
      listCollaborationModes(),
      listModels()
    ]);
    setHealth(nh);
    setThreads(nt.data);
    setModes(nm.data);
    setModels(nmo.data);
    setSelectedThreadId((cur) => {
      if (cur && nt.data.some((thread) => thread.id === cur)) {
        return cur;
      }
      return nt.data[0]?.id ?? null;
    });
    setSelectedModeKey((cur) => {
      if (cur) return cur;
      const nonPlanDefault = nm.data.find((mode) => !isPlanModeOption(mode));
      return nonPlanDefault?.mode ?? nm.data[0]?.mode ?? "";
    });

    if (session.debugAvailable) {
      const [ntr, nhist] = await Promise.all([getTraceStatus(), listDebugHistory(120)]);
      setTraceStatus(ntr);
      setHistory(nhist.history);
      return;
    }

    setTraceStatus(null);
    setHistory([]);
    setSelectedHistoryId("");
    setHistoryDetail(null);
    setActiveTab("chat");
  }, []);

  const loadSelectedThread = useCallback(async (threadId: string) => {
    const includeTurns = !pendingMaterializationThreadIdsRef.current.has(threadId);
    const [live, stream, read] = await Promise.all([
      getLiveState(threadId),
      getStreamEvents(threadId),
      readThread(threadId, { includeTurns })
    ]);
    if ((live.conversationState?.turns.length ?? 0) > 0 || read.thread.turns.length > 0) {
      pendingMaterializationThreadIdsRef.current.delete(threadId);
    }
    setLiveState(live);
    setReadThreadState(read);
    setStreamEvents(stream.events);
  }, []);

  const loadLiveData = useCallback(async (session: AuthSession) => {
    const nh = await getHealth();
    setHealth(nh);
    if (session.debugAvailable) {
      const nhist = await listDebugHistory(120);
      setHistory(nhist.history);
    } else {
      setHistory([]);
    }

    if (selectedThreadIdRef.current) {
      await loadSelectedThread(selectedThreadIdRef.current);
    }
  }, [loadSelectedThread]);

  const refreshAll = useCallback(async () => {
    try {
      setError("");
      const session = await loadAuthContext();
      if (session.requiresAuth && !session.authenticated) {
        setActiveTab("chat");
        setTraceStatus(null);
        setHistory([]);
        setLiveState(null);
        setReadThreadState(null);
        setStreamEvents([]);
        return;
      }

      await loadCoreData(session);
      if (selectedThreadIdRef.current) {
        await loadSelectedThread(selectedThreadIdRef.current);
      }
    } catch (e) {
      handleRequestError(e);
    }
  }, [handleRequestError, loadAuthContext, loadCoreData, loadSelectedThread]);

  useEffect(() => {
    selectedThreadIdRef.current = selectedThreadId;
  }, [selectedThreadId]);

  useEffect(() => {
    setSelectedThreadId((current) => {
      if (!current) {
        return threads[0]?.id ?? null;
      }
      if (threads.some((thread) => thread.id === current)) {
        return current;
      }
      return threads[0]?.id ?? null;
    });
  }, [threads]);

  useEffect(() => {
    const onPopState = () => {
      const next = parseUiStateFromPath(window.location.pathname);
      setSelectedThreadId(next.threadId);
      setActiveTab(next.tab);
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, []);

  useEffect(() => {
    const nextPath = buildPathFromUiState(selectedThreadId, activeTab);
    if (window.location.pathname === nextPath) return;
    window.history.replaceState(null, "", nextPath);
  }, [activeTab, selectedThreadId]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!canAccessCore || !authSession) {
      if (coreRefreshIntervalRef.current) {
        window.clearInterval(coreRefreshIntervalRef.current);
      }
      coreRefreshIntervalRef.current = null;
      return;
    }
    coreRefreshIntervalRef.current = window.setInterval(() => {
      void loadCoreData(authSession).catch((e) => handleRequestError(e));
    }, 5000);
    return () => {
      if (coreRefreshIntervalRef.current) window.clearInterval(coreRefreshIntervalRef.current);
    };
  }, [authSession, canAccessCore, handleRequestError, loadCoreData]);

  useEffect(() => {
    if (!canAccessCore) {
      setLiveState(null);
      setReadThreadState(null);
      setStreamEvents([]);
      return;
    }

    if (!selectedThreadId) {
      setLiveState(null);
      setReadThreadState(null);
      setStreamEvents([]);
      return;
    }
    void loadSelectedThread(selectedThreadId).catch((e) => handleRequestError(e));
  }, [canAccessCore, handleRequestError, loadSelectedThread, selectedThreadId]);

  useEffect(() => {
    if (!canAccessCore || !authSession) {
      setLiveConnectionState("connecting");
      setSseReconnectAttempt(0);
      return;
    }

    setLiveConnectionState(sseReconnectAttempt > 0 ? "reconnecting" : "connecting");
    const source = new EventSource("/events");
    source.onopen = () => {
      setLiveConnectionState("connected");
    };
    source.onmessage = () => {
      setLiveConnectionState("connected");
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        void loadLiveData(authSession).catch((e) => handleRequestError(e));
      }, 800);
    };
    source.onerror = () => {
      setLiveConnectionState("reconnecting");
      source.close();
      if (sseReconnectTimerRef.current !== null) {
        window.clearTimeout(sseReconnectTimerRef.current);
      }
      sseReconnectTimerRef.current = window.setTimeout(() => {
        sseReconnectTimerRef.current = null;
        setSseReconnectAttempt((attempt) => attempt + 1);
      }, 1200);
      void loadAuthContext()
        .then((session) => {
          if (session.requiresAuth && !session.authenticated) {
            setError("Session expired. Enter your PIN to continue.");
          }
        })
        .catch((e) => handleRequestError(e));
    };
    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      if (sseReconnectTimerRef.current !== null) {
        window.clearTimeout(sseReconnectTimerRef.current);
      }
      source.close();
    };
  }, [authSession, canAccessCore, handleRequestError, loadAuthContext, loadLiveData, sseReconnectAttempt]);

  useEffect(() => {
    if (!pendingResponseState) {
      return;
    }

    if (pendingResponseState.threadId !== selectedThreadId) {
      return;
    }

    if (isGenerating) {
      setPendingResponseState(null);
      return;
    }

    const conversationUpdatedAt = getConversationStateUpdatedAt(conversationState);
    const hasConversationProgress =
      conversationUpdatedAt > pendingResponseState.baselineUpdatedAt ||
      conversationItemCount > pendingResponseState.baselineItemCount;

    if (hasConversationProgress) {
      setPendingResponseState(null);
    }
  }, [
    conversationItemCount,
    conversationState,
    isGenerating,
    pendingResponseState,
    selectedThreadId
  ]);

  useEffect(() => {
    if (selectedThreadPollIntervalRef.current !== null) {
      window.clearInterval(selectedThreadPollIntervalRef.current);
      selectedThreadPollIntervalRef.current = null;
    }

    if (!canAccessCore || !selectedThreadId) {
      return;
    }

    const hasPendingResponseForSelectedThread =
      pendingResponseState !== null && pendingResponseState.threadId === selectedThreadId;
    const intervalMs =
      liveConnectionState !== "connected"
        ? 1200
        : isGenerating || hasPendingResponseForSelectedThread
          ? 900
          : 2500;
    selectedThreadPollIntervalRef.current = window.setInterval(() => {
      void loadSelectedThread(selectedThreadId).catch((e) => handleRequestError(e));
    }, intervalMs);

    return () => {
      if (selectedThreadPollIntervalRef.current !== null) {
        window.clearInterval(selectedThreadPollIntervalRef.current);
        selectedThreadPollIntervalRef.current = null;
      }
    };
  }, [
    canAccessCore,
    handleRequestError,
    isGenerating,
    liveConnectionState,
    pendingResponseState,
    loadSelectedThread,
    selectedThreadId
  ]);

  useEffect(() => {
    if (!debugTabAvailable && activeTab === "debug") {
      setActiveTab("chat");
    }
  }, [activeTab, debugTabAvailable]);

  useEffect(() => {
    if (!activeRequest) {
      setSelectedRequestId(null);
      setAnswerDraft({});
      return;
    }
    setSelectedRequestId((cur) => cur ?? activeRequest.id);
    setAnswerDraft((prev) => {
      const next: Record<string, { option: string; freeform: string }> = {};
      for (const q of activeRequest.params.questions) {
        next[q.id] = prev[q.id] ?? { option: "", freeform: "" };
      }
      return next;
    });
  }, [activeRequest]);

  useEffect(() => {
    const cs = conversationState;
    if (!cs) return;
    const remoteSelection = readModeSelectionFromConversationState(cs);
    const remoteModeKey = remoteSelection.modeKey || selectedModeKey || defaultModeOption?.mode || "";
    const remoteSignature = buildModeSignature(
      remoteModeKey,
      remoteSelection.modelId,
      remoteSelection.reasoningEffort
    );

    if (!hasHydratedModeFromLiveState) {
      if (remoteModeKey) setSelectedModeKey(remoteModeKey);
      setSelectedModelId(remoteSelection.modelId);
      setSelectedReasoningEffort(remoteSelection.reasoningEffort);
      lastAppliedModeSignatureRef.current = remoteSignature;
      setHasHydratedModeFromLiveState(true);
      return;
    }

    const localSignature = buildModeSignature(selectedModeKey, selectedModelId, selectedReasoningEffort);
    if (remoteSignature === localSignature) {
      lastAppliedModeSignatureRef.current = remoteSignature;
      if (isModeSyncing) {
        setIsModeSyncing(false);
      }
      return;
    }

    if (remoteSelection.modeKey) {
      setSelectedModeKey(remoteSelection.modeKey);
    } else if (!selectedModeKey && remoteModeKey) {
      setSelectedModeKey(remoteModeKey);
    }
    setSelectedModelId(remoteSelection.modelId);
    setSelectedReasoningEffort(remoteSelection.reasoningEffort);
    lastAppliedModeSignatureRef.current = remoteSignature;
    if (isModeSyncing) {
      setIsModeSyncing(false);
    }
  }, [
    conversationState,
    defaultModeOption?.mode,
    hasHydratedModeFromLiveState,
    isModeSyncing,
    selectedModeKey,
    selectedModelId,
    selectedReasoningEffort
  ]);

  useEffect(() => {
    lastAppliedModeSignatureRef.current = "";
    setHasHydratedModeFromLiveState(false);
    setIsModeSyncing(false);
  }, [selectedThreadId]);

  useEffect(() => {
    writeSidebarCollapsedGroupsToStorage(sidebarCollapsedGroups);
  }, [sidebarCollapsedGroups]);

  // Track whether chat view is at the bottom.
  useEffect(() => {
    if (activeTab !== "chat" || !scrollRef.current) {
      return;
    }

    const scroller = scrollRef.current;
    const updateBottomState = () => {
      const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      setIsChatAtBottom(distanceFromBottom <= 48);
    };

    updateBottomState();
    scroller.addEventListener("scroll", updateBottomState, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", updateBottomState);
    };
  }, [activeTab, selectedThreadId]);

  // Keep chat pinned to bottom only if user is already at the bottom.
  useEffect(() => {
    if (activeTab === "chat" && isChatAtBottom && scrollRef.current) {
      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
    }
  }, [activeTab, conversationItemCount, isChatAtBottom]);

  // Keep bottom pinned when expanded/collapsed blocks change chat height.
  useEffect(() => {
    if (activeTab !== "chat" || !scrollRef.current || !chatContentRef.current) return;
    const scroller = scrollRef.current;
    const content = chatContentRef.current;
    const observer = new ResizeObserver(() => {
      if (!isChatAtBottom) return;
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: "smooth" });
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
    };
  }, [activeTab, isChatAtBottom, selectedThreadId]);

  // New thread selection starts at the bottom.
  useEffect(() => {
    if (activeTab !== "chat" || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    setIsChatAtBottom(true);
    setVisibleChatItemLimit(INITIAL_VISIBLE_CHAT_ITEMS);
  }, [activeTab, selectedThreadId]);

  // Prevent sliding animations when switching chats.
  useEffect(() => {
    setSuppressEntryAnimations(true);
  }, [selectedThreadId]);

  useEffect(() => {
    if (!suppressEntryAnimations) return;
    if (!selectedThreadId) {
      setSuppressEntryAnimations(false);
      return;
    }
    if (!conversationState) return;
    const timer = window.setTimeout(() => setSuppressEntryAnimations(false), 0);
    return () => {
      window.clearTimeout(timer);
    };
  }, [conversationState, selectedThreadId, suppressEntryAnimations]);

  /* Actions */
  const copyCommand = useCallback(async (command: string) => {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
      setError("Clipboard is unavailable in this browser.");
      return;
    }

    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(command);
      window.setTimeout(() => {
        setCopiedCommand((current) => (current === command ? "" : current));
      }, 1200);
    } catch (e) {
      handleRequestError(e);
    }
  }, [handleRequestError]);

  const submitPin = useCallback(async () => {
    const trimmed = authPin.trim();
    if (!trimmed) {
      setError("Enter your PIN to continue.");
      return;
    }

    setIsAuthSubmitting(true);
    try {
      setError("");
      await loginWithPin(trimmed);
      setAuthPin("");
      await refreshAll();
    } catch (e) {
      handleRequestError(e);
    } finally {
      setIsAuthSubmitting(false);
    }
  }, [authPin, handleRequestError, refreshAll]);

  const logoutSession = useCallback(async () => {
    try {
      setError("");
      await logout();
      const session = await loadAuthContext();
      if (session.requiresAuth && !session.authenticated) {
        setActiveTab("chat");
      }
    } catch (e) {
      handleRequestError(e);
    }
  }, [handleRequestError, loadAuthContext]);

  const submitMessage = useCallback(async (draft: string) => {
    if (!selectedThread || !draft.trim()) return;
    setIsBusy(true);
    setPendingResponseState({
      threadId: selectedThread.id,
      baselineUpdatedAt: getConversationStateUpdatedAt(conversationState),
      baselineItemCount: conversationItemCount
    });
    try {
      setError("");
      await sendMessage({ threadId: selectedThread.id, text: draft });
      pendingMaterializationThreadIdsRef.current.delete(selectedThread.id);
      await refreshAll();
    } catch (e) {
      setPendingResponseState(null);
      handleRequestError(e);
    } finally {
      setIsBusy(false);
    }
  }, [conversationItemCount, conversationState, handleRequestError, refreshAll, selectedThread]);

  const applyModeDraft = useCallback(async (draft: {
    modeKey: string;
    modelId: string;
    reasoningEffort: string;
  }) => {
    if (!selectedThreadId) {
      return;
    }

    const mode = modes.find((entry) => entry.mode === draft.modeKey) ?? null;
    if (!mode) {
      return;
    }

    const signature = buildModeSignature(draft.modeKey, draft.modelId, draft.reasoningEffort);
    if (!isModeSyncing && lastAppliedModeSignatureRef.current === signature) {
      return;
    }

    const previousSignature = lastAppliedModeSignatureRef.current;
    lastAppliedModeSignatureRef.current = signature;
    setIsModeSyncing(true);
    try {
      setError("");
      await setCollaborationMode({
        threadId: selectedThreadId,
        collaborationMode: {
          mode: mode.mode,
          settings: {
            model: draft.modelId || null,
            reasoning_effort: draft.reasoningEffort || null,
            developer_instructions: mode.developer_instructions ?? null
          }
        }
      });
      await loadSelectedThread(selectedThreadId);
    } catch (e) {
      lastAppliedModeSignatureRef.current = previousSignature;
      handleRequestError(e);
    } finally {
      setIsModeSyncing(false);
    }
  }, [handleRequestError, isModeSyncing, loadSelectedThread, modes, selectedThreadId]);

  const submitPendingRequest = useCallback(async () => {
    if (!selectedThreadId || !activeRequest) return;
    const answers: Record<string, { answers: string[] }> = {};
    for (const q of activeRequest.params.questions) {
      const cur = answerDraft[q.id] ?? { option: "", freeform: "" };
      const text = cur.option || cur.freeform.trim();
      if (text) answers[q.id] = { answers: [text] };
    }
    setIsBusy(true);
    try {
      setError("");
      await submitUserInput({
        threadId: selectedThreadId,
        requestId: activeRequest.id,
        response: { answers }
      });
      await refreshAll();
    } catch (e) {
      handleRequestError(e);
    } finally {
      setIsBusy(false);
    }
  }, [activeRequest, answerDraft, handleRequestError, refreshAll, selectedThreadId]);

  const skipPendingRequest = useCallback(async () => {
    if (!selectedThreadId || !activeRequest) return;
    setIsBusy(true);
    try {
      setError("");
      await submitUserInput({
        threadId: selectedThreadId,
        requestId: activeRequest.id,
        response: { answers: {} }
      });
      await refreshAll();
    } catch (e) {
      handleRequestError(e);
    } finally {
      setIsBusy(false);
    }
  }, [activeRequest, handleRequestError, refreshAll, selectedThreadId]);

  const runInterrupt = useCallback(async () => {
    if (!selectedThreadId) return;
    setIsBusy(true);
    try {
      setError("");
      await interruptThread({ threadId: selectedThreadId });
      await refreshAll();
    } catch (e) {
      handleRequestError(e);
    } finally {
      setIsBusy(false);
    }
  }, [handleRequestError, refreshAll, selectedThreadId]);

  const loadHistoryDetail = useCallback(async (id: string) => {
    if (!id) { setHistoryDetail(null); return; }
    const detail = await getHistoryEntry(id);
    setHistoryDetail(detail);
  }, []);

  useEffect(() => {
    if (!debugTabAvailable) {
      return;
    }
    void loadHistoryDetail(selectedHistoryId).catch((e) => handleRequestError(e));
  }, [debugTabAvailable, handleRequestError, loadHistoryDetail, selectedHistoryId]);

  const handleAnswerChange = useCallback(
    (questionId: string, field: "option" | "freeform", value: string) => {
      setAnswerDraft((prev) => ({
        ...prev,
        [questionId]: { ...(prev[questionId] ?? { option: "", freeform: "" }), [field]: value }
      }));
    },
    []
  );

  const createNewThread = useCallback(async (projectPath: string) => {
    const trimmedProjectPath = projectPath.trim();
    if (!trimmedProjectPath) {
      setError("Cannot create thread: missing project path");
      return;
    }
    setIsBusy(true);
    try {
      setError("");
      const created = await createThread({ cwd: trimmedProjectPath });
      pendingMaterializationThreadIdsRef.current.add(created.threadId);
      setSelectedThreadId(created.threadId);
      selectedThreadIdRef.current = created.threadId;
      setMobileSidebarOpen(false);
      await refreshAll();
    } catch (e) {
      handleRequestError(e);
    } finally {
      setIsBusy(false);
    }
  }, [handleRequestError, refreshAll]);

  const renderSidebarContent = (viewport: "desktop" | "mobile"): React.JSX.Element => (
    <>
      <div className="flex items-center justify-between px-4 h-14 border-b border-sidebar-border shrink-0">
        <span className="text-sm font-semibold">Farfield</span>
        <div className="flex items-center gap-1">
          {viewport === "desktop" && (
            <IconBtn onClick={() => setDesktopSidebarOpen(false)} title="Hide sidebar">
              <PanelLeft size={15} />
            </IconBtn>
          )}
          {viewport === "mobile" && (
            <Button
              type="button"
              onClick={() => setMobileSidebarOpen(false)}
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
            >
              <X size={14} />
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden py-2 pl-2 pr-0">
        {threads.length === 0 && (
          <div className="px-4 py-6 text-xs text-muted-foreground text-center">No threads</div>
        )}
        <div className="space-y-2 pr-2">
          {groupedThreads.map((group) => {
            const hasSelectedThread = group.threads.some((thread) => thread.id === selectedThreadId);
            const isCollapsed = hasSelectedThread ? false : Boolean(sidebarCollapsedGroups[group.key]);
            return (
              <div key={group.key} className="space-y-1">
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    onClick={() =>
                      setSidebarCollapsedGroups((prev) => ({
                        ...prev,
                        [group.key]: !isCollapsed
                      }))
                    }
                    variant="ghost"
                    className="h-6 flex-1 justify-start gap-2 rounded-lg px-2 py-1 text-left text-[13px] tracking-tight font-normal text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  >
                    {isCollapsed ? (
                      <Folder size={13} className="shrink-0" />
                    ) : (
                      <FolderOpen size={13} className="shrink-0" />
                    )}
                    <span className="min-w-0 truncate">{group.label}</span>
                  </Button>
                  <IconBtn
                    onClick={() => {
                      if (!group.projectPath) {
                        return;
                      }
                      void createNewThread(group.projectPath);
                    }}
                    title={
                      group.projectPath
                        ? `New thread in ${group.label}`
                        : "Cannot create thread: missing project path"
                    }
                    disabled={isBusy || !group.projectPath}
                  >
                    <Plus size={14} />
                  </IconBtn>
                </div>
                <AnimatePresence initial={false}>
                  {!isCollapsed && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.16, ease: "easeInOut" }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-1 pl-4 pt-0.5">
                        {group.threads.map((thread) => {
                          const isSelected = thread.id === selectedThreadId;
                          return (
                            <Button
                              key={thread.id}
                              type="button"
                              onClick={() => {
                                setSelectedThreadId(thread.id);
                                setMobileSidebarOpen(false);
                              }}
                              variant="ghost"
                              className={`w-full min-w-0 h-auto flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] tracking-tight font-normal transition-colors ${
                                isSelected
                                  ? "bg-muted/90 text-foreground shadow-sm"
                                  : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                              }`}
                            >
                              <span className="min-w-0 flex-1 truncate leading-5">{threadLabel(thread)}</span>
                              {thread.updatedAt && (
                                <span className="shrink-0 text-[10px] text-muted-foreground/50">
                                  {formatDate(thread.updatedAt)}
                                </span>
                              )}
                            </Button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>

      <div className="p-3 border-t border-sidebar-border shrink-0 flex items-center justify-between gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted/40 transition-colors cursor-default min-w-0">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  allSystemsReady
                    ? "bg-success"
                    : hasAnySystemFailure
                      ? "bg-danger"
                      : "bg-muted-foreground/40"
                }`}
              />
              <span className="font-mono truncate">commit {commitLabel}</span>
            </div>
          </TooltipTrigger>
          <TooltipContent side="top" align="start" className="space-y-1 text-xs">
            <div className="font-mono text-[11px]">commit {commitLabel}</div>
            <div>App: {health?.state.appReady ? "ok" : "not ready"}</div>
            <div>IPC: {health?.state.ipcConnected ? "connected" : "disconnected"}</div>
            <div>Init: {health?.state.ipcInitialized ? "ready" : "not ready"}</div>
            {health?.state.lastError && (
              <div className="max-w-64 break-words text-destructive">
                Error: {health.state.lastError}
              </div>
            )}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <a
              href="https://github.com/achimala/farfield"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors shrink-0"
            >
              <Github size={14} />
            </a>
          </TooltipTrigger>
          <TooltipContent side="top" align="end">GitHub</TooltipContent>
        </Tooltip>
      </div>
    </>
  );

  const tailscaleUpCommand = "tailscale up";
  const runRemoteCommand = "FARFIELD_AUTH_PIN=<your-pin> pnpm dev:remote";
  const tailscaleIpCommand = "tailscale ip -4";

  /* ── Render ─────────────────────────────────────────────── */
  return (
    <TooltipProvider delayDuration={120}>
      {authSession === null ? (
        <div className="min-h-screen flex items-center justify-center bg-background px-4">
          <div className="text-sm text-muted-foreground">Connecting to Farfield...</div>
        </div>
      ) : isLocked ? (
        <div className="min-h-screen flex items-center justify-center bg-background px-4 py-8">
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-sm space-y-6">
            <div className="space-y-1">
              <h1 className="text-xl font-semibold">Farfield is locked</h1>
              <p className="text-sm text-muted-foreground">
                Enter your PIN to continue with full remote control.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="remote-pin">PIN</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="remote-pin"
                  value={authPin}
                  onChange={(e) => setAuthPin(e.target.value)}
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  placeholder="Enter PIN"
                  className="h-10 text-base"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void submitPin();
                    }
                  }}
                />
                <Button type="button" onClick={() => void submitPin()} disabled={isAuthSubmitting}>
                  {isAuthSubmitting ? "Unlocking..." : "Unlock"}
                </Button>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Remote access setup</span>
                <span className="text-xs text-muted-foreground">
                  Debug: {authSession.debugAvailable ? "Enabled" : "Disabled"}
                </span>
              </div>
              <div className="text-xs text-muted-foreground space-y-1">
                <div>Tailscale installed: {remoteStatus?.tailscaleInstalled ? "Yes" : "No"}</div>
                <div>Host binding: {remoteStatus?.host ?? "unknown"}:{String(remoteStatus?.port ?? 4311)}</div>
              </div>

              {[tailscaleUpCommand, runRemoteCommand, tailscaleIpCommand].map((command) => (
                <div key={command} className="flex items-center gap-2">
                  <code className="flex-1 rounded-md bg-background px-2 py-1 text-xs overflow-x-auto">
                    {command}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7"
                    onClick={() => void copyCommand(command)}
                  >
                    {copiedCommand === command ? "Copied" : "Copy"}
                  </Button>
                </div>
              ))}

              <div className="space-y-1">
                <div className="text-xs font-medium">Open from iPhone:</div>
                {tailscaleConnectUrls.length > 0 ? (
                  tailscaleConnectUrls.map((url) => (
                    <div key={url} className="flex items-center gap-2">
                      <code className="flex-1 rounded-md bg-background px-2 py-1 text-xs overflow-x-auto">
                        {url}
                      </code>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7"
                        onClick={() => void copyCommand(url)}
                      >
                        {copiedCommand === url ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-muted-foreground">
                    No Tailscale IPv4 address found yet. Run `tailscale up` on this Mac.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
      <div className="app-shell flex bg-background text-foreground font-sans">

      {/* Mobile sidebar backdrop */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="md:hidden fixed inset-0 bg-black/50 z-40"
            onClick={() => setMobileSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Desktop sidebar */}
      <AnimatePresence initial={false}>
        {desktopSidebarOpen && (
          <motion.aside
            key="desktop-sidebar"
            initial={{ x: -280, opacity: 0.94 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -280, opacity: 0.94 }}
            transition={{ type: "spring", stiffness: 380, damping: 36, mass: 0.7 }}
            className="hidden md:flex fixed left-0 top-[env(safe-area-inset-top)] bottom-[env(safe-area-inset-bottom)] z-30 w-64 flex-col border-r border-sidebar-border bg-sidebar shadow-xl"
          >
            {renderSidebarContent("desktop")}
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Mobile sidebar */}
      <AnimatePresence initial={false}>
        {mobileSidebarOpen && (
          <motion.aside
            key="mobile-sidebar"
            initial={{ x: -280 }}
            animate={{ x: 0 }}
            exit={{ x: -280 }}
            transition={{ type: "spring", stiffness: 380, damping: 36, mass: 0.7 }}
            className="md:hidden fixed left-0 top-[env(safe-area-inset-top)] bottom-[env(safe-area-inset-bottom)] z-50 w-64 flex flex-col border-r border-sidebar-border bg-sidebar shadow-xl"
          >
            {renderSidebarContent("mobile")}
          </motion.aside>
        )}
      </AnimatePresence>

      {/* ── Main area ───────────────────────────────────────── */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[margin] duration-200 ${
          desktopSidebarOpen ? "md:ml-64" : "md:ml-0"
        }`}
      >

        {/* Header */}
        <header className="flex items-center justify-between px-3 h-14 border-b border-border shrink-0 gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="md:hidden">
              <IconBtn onClick={() => setMobileSidebarOpen(true)} title="Threads">
                <Menu size={15} />
              </IconBtn>
            </div>
            {!desktopSidebarOpen && (
              <div className="hidden md:block">
                <IconBtn onClick={() => setDesktopSidebarOpen(true)} title="Show sidebar">
                  <PanelLeft size={15} />
                </IconBtn>
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-medium truncate leading-5">
                {selectedThread ? threadLabel(selectedThread) : "No thread selected"}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <span className={`hidden sm:inline text-[11px] mr-1 ${liveConnectionToneClass}`}>
              {liveConnectionLabel}
            </span>
            <IconBtn
              onClick={() => void refreshAll()}
              disabled={isBusy || isAuthSubmitting}
              title="Refresh"
            >
              <RefreshCcw size={14} className={isBusy ? "animate-spin" : ""} />
            </IconBtn>
            {debugTabAvailable && (
              <IconBtn
                onClick={() => setActiveTab(activeTab === "debug" ? "chat" : "debug")}
                active={activeTab === "debug"}
                title="Debug"
              >
                <Bug size={14} />
              </IconBtn>
            )}
            {requiresAuth && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => void logoutSession()}
              >
                Lock
              </Button>
            )}
            <IconBtn onClick={toggleTheme} title="Toggle theme">
              {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
            </IconBtn>
          </div>
        </header>

        {/* Error bar */}
        <AnimatePresence>
          {error && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden shrink-0"
            >
              <div className="flex items-center justify-between px-4 py-2 bg-destructive/10 border-b border-destructive/20 text-sm text-destructive">
                <span className="truncate">{error}</span>
                <Button
                  type="button"
                  onClick={() => setError("")}
                  variant="ghost"
                  size="icon"
                  className="ml-3 h-6 w-6 shrink-0 opacity-60 hover:opacity-100"
                >
                  <X size={13} />
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ── Chat tab ──────────────────────────────────────── */}
        {activeTab === "chat" && (
          <div className="relative flex-1 flex flex-col min-h-0">

            {/* Conversation */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto">
              <AnimatePresence initial={false} mode="wait">
                <motion.div
                  key={selectedThreadId ?? "__no_thread__"}
                  ref={chatContentRef}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14, ease: "easeOut" }}
                  className="max-w-3xl mx-auto px-4 py-8"
                >
                  {turns.length === 0 ? (
                    <div className="text-center py-20 text-sm text-muted-foreground">
                      {selectedThread ? "No messages yet" : "Select a thread from the sidebar"}
                    </div>
                  ) : (
                    <motion.div layout={allowEntryLayoutAnimations} className="space-y-8">
                      {hasHiddenChatItems && (
                        <div className="flex justify-center">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-full"
                            onClick={() => {
                              setVisibleChatItemLimit((limit) =>
                                Math.min(conversationItemCount, limit + VISIBLE_CHAT_ITEMS_STEP)
                              );
                            }}
                          >
                            Show older messages ({firstVisibleChatItemIndex})
                          </Button>
                        </div>
                      )}
                      {visibleTurns.map(({ turn, turnIndex, visibleItems }) => {
                        const isLastTurn = turnIndex === turns.length - 1;
                        const turnInProgress = isLastTurn && isGenerating;
                        const items = turn.items ?? [];
                        return (
                          <motion.div layout={allowEntryLayoutAnimations} key={turn.turnId ?? turnIndex} className="space-y-5">
                            <AnimatePresence initial={false}>
                            {visibleItems.map(({ item, itemIndexInTurn, globalItemIndex }) => (
                              <motion.div
                                layout={allowEntryLayoutAnimations}
                                key={item.id ?? `${turnIndex}-${itemIndexInTurn}`}
                                initial={suppressEntryAnimations ? false : { opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -8 }}
                                transition={{ duration: 0.2, ease: "easeOut" }}
                              >
                                <ConversationItem
                                  item={item}
                                  isLast={globalItemIndex === conversationItemCount - 1}
                                  turnIsInProgress={turnInProgress}
                                  previousItemType={items[itemIndexInTurn - 1]?.type}
                                  nextItemType={items[itemIndexInTurn + 1]?.type}
                                />
                              </motion.div>
                            ))}
                            </AnimatePresence>
                          </motion.div>
                        );
                      })}
                    </motion.div>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>

            <AnimatePresence initial={false}>
              {!isChatAtBottom && turns.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.18 }}
                  className="absolute left-1/2 -translate-x-1/2 bottom-[7.25rem] md:bottom-[7.75rem] z-20"
                >
                  <Button
                    type="button"
                    onClick={() => {
                      if (!scrollRef.current) return;
                      scrollRef.current.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
                      setIsChatAtBottom(true);
                    }}
                    size="icon"
                    className="h-10 w-10 rounded-full border border-border bg-card text-foreground shadow-lg hover:bg-muted"
                  >
                    <ArrowDown size={16} />
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Input area */}
            <div className="border-t border-border px-4 py-4 shrink-0">
              <div className="max-w-3xl mx-auto space-y-2">

                {/* Pending user input */}
                <AnimatePresence>
                  {activeRequest && (
                    <PendingRequestCard
                      request={activeRequest}
                      answerDraft={answerDraft}
                      onDraftChange={handleAnswerChange}
                      onSubmit={() => void submitPendingRequest()}
                      onSkip={() => void skipPendingRequest()}
                      isBusy={isBusy}
                    />
                  )}
                </AnimatePresence>

                {/* Composer */}
                <div className="flex flex-col gap-2">
                  {isResponseActive && (
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Loader2 size={9} className="animate-spin" />
                      <span>{isGenerating ? "generating" : "awaiting response"}</span>
                    </div>
                  )}
                  <ChatComposer
                    canSend={Boolean(selectedThread)}
                    isBusy={isBusy}
                    isGenerating={isGenerating}
                    isWaitingForResponse={isWaitingForResponse}
                    onInterrupt={runInterrupt}
                    onSend={submitMessage}
                  />

                  {/* Toolbar */}
                  <div className="flex items-center gap-1 min-w-0 overflow-x-auto overflow-y-hidden whitespace-nowrap">
                    <Button
                      type="button"
                      onClick={() => {
                        if (!planModeOption) return;
                        const nextModeKey = isPlanModeEnabled
                          ? (defaultModeOption?.mode ?? selectedModeKey)
                          : planModeOption.mode;
                        if (!nextModeKey) return;
                        setSelectedModeKey(nextModeKey);
                        void applyModeDraft({
                          modeKey: nextModeKey,
                          modelId: selectedModelId,
                          reasoningEffort: selectedReasoningEffort
                        });
                      }}
                      variant="ghost"
                      size="sm"
                      className={`h-8 shrink-0 rounded-full px-2 text-xs ${
                        isPlanModeEnabled
                          ? "bg-blue-500/15 text-blue-600 hover:bg-blue-500/20 dark:text-blue-300"
                          : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                      }`}
                      disabled={!selectedThreadId || !planModeOption}
                    >
                      {isPlanModeEnabled ? <CircleDot size={10} /> : <Circle size={10} />}
                      Plan
                    </Button>
                    <Select
                      value={selectedModelId || APP_DEFAULT_VALUE}
                      onValueChange={(value) => {
                        const nextModelId = value === APP_DEFAULT_VALUE ? "" : value;
                        setSelectedModelId(nextModelId);
                        void applyModeDraft({
                          modeKey: selectedModeKey,
                          modelId: nextModelId,
                          reasoningEffort: selectedReasoningEffort
                        });
                      }}
                      disabled={!selectedThreadId || !selectedModeKey}
                    >
                      <SelectTrigger className="h-8 w-[132px] sm:w-[176px] shrink-0 rounded-full border-0 bg-transparent dark:bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:text-foreground focus-visible:ring-0">
                        <SelectValue placeholder="Model" />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value={APP_DEFAULT_VALUE}>{ASSUMED_APP_DEFAULT_MODEL}</SelectItem>
                        {modelOptionsWithoutAssumedDefault.map((option) => (
                          <SelectItem key={option.id} value={option.id}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Select
                      value={selectedReasoningEffort || APP_DEFAULT_VALUE}
                      onValueChange={(value) => {
                        const nextReasoningEffort = value === APP_DEFAULT_VALUE ? "" : value;
                        setSelectedReasoningEffort(nextReasoningEffort);
                        void applyModeDraft({
                          modeKey: selectedModeKey,
                          modelId: selectedModelId,
                          reasoningEffort: nextReasoningEffort
                        });
                      }}
                      disabled={!selectedThreadId || !selectedModeKey}
                    >
                      <SelectTrigger className="h-8 w-[104px] sm:w-[148px] shrink-0 rounded-full border-0 bg-transparent dark:bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:text-foreground focus-visible:ring-0">
                        <SelectValue placeholder="Effort" />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value={APP_DEFAULT_VALUE}>{ASSUMED_APP_DEFAULT_EFFORT}</SelectItem>
                        {effortOptionsWithoutAssumedDefault.map((option) => (
                          <SelectItem key={option} value={option}>
                            {option}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <span
                      className={`inline-flex w-3 items-center justify-center text-xs text-muted-foreground transition-opacity ${
                        isModeSyncing ? "opacity-100" : "opacity-0"
                      }`}
                    >
                      <Loader2 size={10} className={isModeSyncing ? "animate-spin" : ""} />
                    </span>
                    {pendingRequests.length > 0 && (
                      <span className="shrink-0 text-xs text-amber-500 dark:text-amber-400">
                        {pendingRequests.length} pending
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Debug tab ─────────────────────────────────────── */}
        {activeTab === "debug" && debugTabAvailable && (
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            <div className="flex-1 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_300px] min-h-0 divide-y md:divide-y-0 md:divide-x divide-border overflow-hidden">

              {/* Left: History */}
              <div className="flex flex-col min-h-0 overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-border shrink-0">
                  <Activity size={13} className="text-muted-foreground" />
                  <span className="text-sm font-medium">History</span>
                  <span className="text-xs text-muted-foreground/60">{history.length} entries</span>
                </div>

                <div className="flex-1 grid grid-cols-[200px_minmax(0,1fr)] min-h-0 divide-x divide-border overflow-hidden">
                  {/* Entry list */}
                  <div className="overflow-y-auto py-1">
                    {history
                      .slice()
                      .reverse()
                      .map((entry) => (
                        <Button
                          key={entry.id}
                          type="button"
                          onClick={() => setSelectedHistoryId(entry.id)}
                          variant="ghost"
                          className={`w-full h-auto flex-col items-start justify-start gap-0 rounded-none px-3 py-2 text-left transition-colors ${
                            selectedHistoryId === entry.id
                              ? "bg-muted text-foreground"
                              : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 mb-0.5">
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-mono uppercase leading-4 ${
                                entry.direction === "in"
                                  ? "bg-success/15 text-success"
                                  : entry.direction === "out"
                                  ? "bg-blue-500/15 text-blue-400"
                                  : "bg-muted text-muted-foreground"
                              }`}
                            >
                              {entry.source} {entry.direction}
                            </span>
                          </div>
                          <div className="text-[10px] text-muted-foreground/50 font-mono truncate">
                            {entry.at}
                          </div>
                        </Button>
                      ))}
                  </div>

                  {/* Payload detail */}
                  <div className="overflow-y-auto p-3 space-y-3">
                    {!historyDetail ? (
                      <div className="text-xs text-muted-foreground py-4">Select an entry</div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <Label
                            htmlFor="wait-for-replay-response"
                            className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground cursor-pointer"
                          >
                            <Checkbox
                              id="wait-for-replay-response"
                              checked={waitForReplayResponse}
                              onCheckedChange={(checked) =>
                                setWaitForReplayResponse(checked === true)
                              }
                            />
                            wait for response
                          </Label>
                          <Button
                            type="button"
                            onClick={() =>
                              void replayHistoryEntry({
                                entryId: historyDetail.entry.id,
                                waitForResponse: waitForReplayResponse
                              }).then(refreshAll)
                            }
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                          >
                            Replay
                          </Button>
                        </div>
                        <pre className="font-mono text-[11px] text-muted-foreground leading-5 whitespace-pre-wrap break-words">
                          {JSON.stringify(historyDetail.fullPayload, null, 2)}
                        </pre>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Trace + Stream Events */}
              <div className="flex flex-col min-h-0 overflow-hidden divide-y divide-border">

                {/* Trace controls */}
                <div className="p-4 space-y-3 shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">Trace</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                        traceStatus?.active
                          ? "bg-success/15 text-success"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {traceStatus?.active ? "recording" : "idle"}
                    </span>
                  </div>
                  <Input
                    value={traceLabel}
                    onChange={(e) => setTraceLabel(e.target.value)}
                    placeholder="label"
                    className="h-7 text-base md:text-xs"
                  />
                  <Input
                    value={traceNote}
                    onChange={(e) => setTraceNote(e.target.value)}
                    placeholder="marker note"
                    className="h-7 text-base md:text-xs"
                  />
                  <div className="flex gap-1.5">
                    {(["Start", "Mark", "Stop"] as const).map((btn) => (
                      <Button
                        key={btn}
                        type="button"
                        onClick={() => {
                          const action =
                            btn === "Start"
                              ? startTrace(traceLabel)
                              : btn === "Mark"
                              ? markTrace(traceNote)
                              : stopTrace();
                          void action.then(refreshAll);
                        }}
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                      >
                        {btn}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Stream events */}
                <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
                  <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border shrink-0">
                    <span className="text-xs font-medium">Stream Events</span>
                    <span className="text-xs text-muted-foreground/60">{streamEvents.length}</span>
                  </div>
                  <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                    {streamEvents
                      .slice()
                      .reverse()
                      .map((evt, i) => (
                        <StreamEventCard key={i} event={evt} />
                      ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      </div>
      )}
    </TooltipProvider>
  );
}

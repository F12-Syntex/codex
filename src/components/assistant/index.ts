/**
 * The assistant's parts.
 *   reader: `<HelpColumn>` (`src/app/reader/components/scene`), fed by `useAssistantRequests`
 *   a whole page or column: `<AssistantPanel host="buddy" | "wiki" … />`
 *   your own layout: `useConversation` + `<ConversationView chat size="page" />` + `<ThreadRows>`
 *   words: `<VocabularyDeck>`, `<DefinePopover>`
 * Ask from anywhere: `openAssistant(seed, opts)` from `@/lib/assistant/open`.
 */

export { AssistantPanel, ConversationView, HeaderButton, type AssistantPanelProps, type AssistantHost, type ConversationViewProps } from "./AssistantPanel";
export { useConversation, type Conversation } from "./useConversation";
export { ConversationComposer } from "./ConversationComposer";
export { useAssistantRequests } from "./useAssistantRequests";
export { AssistantUIProvider, defaultReveal } from "./context";
export { VocabularyDeck, type VocabularyDeckProps } from "./VocabularyDeck";
export { DefinePopover, type DefinePopoverProps } from "./DefinePopover";
export { ProposalCard } from "./ProposalCard";
export { CitationChip } from "./CitationChip";
export { MessageRenderer, EntityMention, InlineMarkdown } from "./MessageRenderer";
export { Composer } from "./Composer";
export { QuickActions, SuggestionChip } from "./QuickActions";
export { Messages, Thread, type ThreadSize } from "./Thread";
export { ThreadList, ThreadRows } from "./ThreadList";
export { openAssistant, onOpenAssistant } from "@/lib/assistant/open";

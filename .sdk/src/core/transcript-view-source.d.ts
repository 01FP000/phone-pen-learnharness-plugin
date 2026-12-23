import type { LhMessage } from "./native-messages.ts";
import type { LhViewMessage, LhViewPart } from "./view.ts";
/** Private projection bookkeeping. It never follows projected objects across
 * a detached session view, a serialization boundary, or the plugin SDK. */
interface TranscriptViewSource {
    readonly message: LhMessage;
    readonly messageIndex: number;
    readonly contentIndex?: number;
}
export declare function provisionalTranscriptSource(message: LhMessage): number;
/** A start/end update replaces bytes, not the live occurrence. Only the
 * session model, which owns the wire slot, may carry its generation forward. */
export declare function continueTranscriptSource(previous: LhMessage, update: LhMessage): void;
export declare function transcriptViewSource(view: LhViewMessage | LhViewPart): TranscriptViewSource | undefined;
export declare function withTranscriptViewSource<T extends LhViewMessage | LhViewPart>(view: T, message: LhMessage, messageIndex: number, contentIndex?: number): T;
export {};

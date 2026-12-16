export {
  applyHidingStyle,
  attach,
  autoAttach,
  collectSignals,
  getEnvironmentDetector,
  getHandle,
} from './attach';
export type { AttachOptions, AutoAttachOptions, SignalsHandle } from './attach';
export {
  BehavioralCollector,
  MAX_TIMING_SAMPLES,
  createEmptyBehavioralSignals,
} from './behavioral/collector';
export { calculateVariance, sampleArray } from './behavioral/utils';
export { EnvironmentDetector } from './environment/detector';
export {
  FIELD_CLASSES,
  FIELD_NAMES,
  HIDING_DECLARATIONS,
  HIDING_STYLE,
  HIDING_STYLE_OBJECT,
  HONEYPOT_LABEL,
  OFFSCREEN_CLASS,
  SIGNAL_KINDS,
  WRAPPER_CLASSES,
  renderFieldsHtml,
} from './fields';
export type { FieldSelection, RenderFieldsOptions, SignalFieldValues, SignalKind } from './fields';
export type {
  BehavioralSignals,
  CollectionError,
  EnvironmentSignals,
  ScreenInfo,
  TimingPair,
} from './types';

declare const __ACTIVELAYER_SIGNALS_VERSION__: string;

/** Version of this package. */
export const VERSION: string = __ACTIVELAYER_SIGNALS_VERSION__;

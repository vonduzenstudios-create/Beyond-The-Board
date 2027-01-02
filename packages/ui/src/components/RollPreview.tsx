import { rollPreviewText, type RollPreviewOptions } from '../view-models/roll-preview';

export function RollPreview(props: RollPreviewOptions) {
  const text = rollPreviewText(props);
  return text ? <small>{text}</small> : null;
}

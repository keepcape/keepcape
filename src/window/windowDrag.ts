export type WindowDragAttrs = Record<string, string>

type WindowDragBindings = {
  dragAttrs: WindowDragAttrs
  noDragAttrs: WindowDragAttrs
}

const bindings: WindowDragBindings = {
  dragAttrs: {},
  noDragAttrs: {},
}

export const configureWindowDrag = (next: {
  dragAttrs?: WindowDragAttrs
  noDragAttrs?: WindowDragAttrs
}) => {
  bindings.dragAttrs = next.dragAttrs ?? {}
  bindings.noDragAttrs = next.noDragAttrs ?? {}
}

export const useWindowDrag = () => bindings

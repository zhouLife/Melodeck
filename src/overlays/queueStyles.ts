import { theme } from "../ui/theme";

// Material You Dark Handheld Queue Drawer styles. Mounted with this modal only.
export const queueStyles = `
.FullModalOverlay:has(.dm-queue-modal) > .ModalOverlayBackground {
  background: rgba(8, 10, 14, 0.58);
  backdrop-filter: blur(6px);
}
.dm-queue-modal .dm-queue-dialog.DialogContent {
  position: fixed;
  inset: 48px 1.25rem 44px auto;
  width: clamp(22rem, 48vw, 29rem);
  max-width: calc(100vw - 2.5rem);
  height: auto;
  min-height: 0;
  max-height: none;
  margin: 0;
  padding: 0;
  background: ${theme.surface1};
  color: ${theme.text};
  border: 1px solid ${theme.outline};
  border-radius: ${theme.radiusLg}px;
  corner-shape: squircle;
  box-shadow: -20px 0 48px rgba(0, 0, 0, 0.48);
  overflow: hidden;
}
.dm-queue-dialog .DialogContent_InnerWidth,
.dm-queue-dialog .DialogContent_InnerWidth > form {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: none;
  height: 100%;
  min-height: 0;
  margin: 0;
  padding: 0;
}
.dm-queue-shell { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.dm-queue-header {
  display: flex; align-items: center; gap: 0.55rem;
  padding: 0.95rem 1.1rem;
  background: ${theme.surface2};
  border-bottom: 1px solid ${theme.outline};
  flex-shrink: 0;
}
.dm-queue-title { margin: 0; font-size: 1.08rem; font-weight: 700; flex: 1; min-width: 0; }
.dm-queue-count {
  color: ${theme.textDim}; font-size: 0.78rem; font-weight: 600;
  margin-left: 0.5rem; white-space: nowrap;
  padding: 0.12rem 0.5rem; border-radius: 999px; background: ${theme.surface3};
}
.dm-queue-action {
  display: flex; align-items: center; justify-content: center;
  min-height: 2.25rem; padding: 0 0.75rem; box-sizing: border-box;
  border-radius: 999px; background: ${theme.surface3}; color: ${theme.text};
  font-size: 0.84rem; font-weight: 600; cursor: pointer; flex-shrink: 0;
}
.dm-queue-close { width: 2.25rem; padding: 0; }
.dm-queue-list {
  flex: 1; min-height: 0; overflow-y: auto; padding: 0.55rem 0.75rem; scroll-padding: 0.75rem;
  scrollbar-width: thin;
  scrollbar-color: rgba(196, 208, 228, 0.34) transparent;
}
.dm-queue-row {
  display: flex; align-items: center; gap: 0.7rem; position: relative;
  height: 68px; margin: 3px 0; padding: 0.5rem 0.65rem; box-sizing: border-box;
  border-radius: 14px; border: 1px solid transparent; cursor: pointer;
}
.dm-queue-row[data-current="true"] {
  background: color-mix(in oklab, ${theme.accent} 16%, ${theme.surface2});
  border-color: color-mix(in oklab, ${theme.accent} 36%, transparent);
}
.dm-queue-row[data-current="true"]::after {
  content: ""; position: absolute; left: 4px; top: 0.85rem; bottom: 0.85rem;
  width: 3px; background: ${theme.accent}; border-radius: 99px;
}
.dm-queue-dialog .dm-queue-focus {
  outline: 2.5px solid ${theme.accent} !important; outline-offset: -2px;
  background: ${theme.surface2}; color: ${theme.text};
}
.dm-queue-cover {
  width: 48px; height: 48px; object-fit: cover; border-radius: 10px;
  background: ${theme.surface3}; flex-shrink: 0;
}
.dm-queue-track { flex: 1; min-width: 0; }
.dm-queue-track-name { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 0.94rem; font-weight: 600; }
.dm-queue-track-singer { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: ${theme.textDim}; font-size: 0.8rem; margin-top: 0.18rem; }
.dm-queue-duration { color: ${theme.textDim}; font-size: 0.8rem; font-variant-numeric: tabular-nums; }
.dm-queue-marker { width: 1rem; color: ${theme.textDim}; font-size: 0.76rem; text-align: center; flex-shrink: 0; }
.dm-queue-marker[data-current="true"] { color: ${theme.accent}; }
.dm-queue-radio { flex: 1; min-height: 0; overflow-y: auto; padding: 1.25rem; }
.dm-queue-label { color: ${theme.textDim}; font-size: 0.8rem; margin-bottom: 0.75rem; font-weight: 600; }
.dm-queue-radio-track { display: flex; align-items: center; gap: 0.85rem; }
.dm-queue-radio-track .dm-queue-cover { width: 64px; height: 64px; border-radius: 14px; }
.dm-queue-radio-track .dm-queue-track-name { font-size: 1.05rem; }
.dm-queue-description { color: ${theme.textDim}; font-size: 0.85rem; line-height: 1.6; margin: 1.25rem 0 0; }
.dm-queue-secondary { padding: 0.8rem 1.1rem; border-top: 1px solid ${theme.outline}; flex-shrink: 0; }
.dm-queue-secondary .dm-queue-action { width: fit-content; }
.dm-queue-message { margin: auto; padding: 1.5rem; text-align: center; color: ${theme.textDim}; font-size: 0.9rem; }
.dm-queue-message .dm-queue-action { margin-top: 1rem; }
@media (max-width: 540px) {
  .dm-queue-modal .dm-queue-dialog.DialogContent { inset-inline: 1rem; width: auto; max-width: none; }
}
@media (max-height: 380px) {
  .dm-queue-modal .dm-queue-dialog.DialogContent { top: 32px; bottom: 36px; }
  .dm-queue-header { padding-block: 0.5rem; }
}
`;

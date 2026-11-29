import { useId, type ReactNode } from 'react';
import { useMediaQuery } from '../../utils/theme';
import { css } from 'styled-components';
import {
  Modal as AdmiralModal,
  ModalTitle,
  ModalContent,
  ModalButtonPanel,
} from '@admiral-ds/react-ui';

const mobileSheetOverlay = css`
  align-items: flex-end;

  & > .app-modal {
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    width: 100%;
    max-height: min(92dvh, 760px);
    transform: none;
  }
`;

export interface ModalProps {
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  /** Sticky footer with the main actions, always reachable above the keyboard */
  footer?: ReactNode;
  size?: 'md' | 'lg';
}

/**
 * Accessible dialog using Admiral DS Modal component.
 * Includes focus trapping, Escape listener, backdrop, close button, and responsive design.
 */
export function Modal({ onClose, title, description, children, footer, size = 'md' }: ModalProps) {
  const titleId = useId();
  const mobile = useMediaQuery('(max-width: 639px)');
  return (
    <AdmiralModal
      mobile={mobile}
      className="app-modal"
      overlayClassName="app-modal-overlay"
      overlayStyledCss={mobile ? mobileSheetOverlay : undefined}
      style={{
        borderRadius: mobile ? '24px 24px 0 0' : '24px',
        paddingBlock: '24px',
        background: 'var(--surface)',
      }}
      aria-labelledby={titleId}
      dimension={size === 'lg' ? 'l' : 'm'}
      onClose={onClose}
      closeOnEscapeKeyDown
      closeOnOutsideClick
      displayCloseIcon
    >
      <ModalTitle id={titleId} className="app-modal-title">{title}</ModalTitle>
      {description && (
        <div className="px-6 pb-2 -mt-1 text-sm text-ink-2">
          {description}
        </div>
      )}
      <ModalContent>
        <div className="app-modal-content py-1">
          {children}
        </div>
      </ModalContent>
      {footer && <ModalButtonPanel className="app-modal-footer">{footer}</ModalButtonPanel>}
    </AdmiralModal>
  );
}

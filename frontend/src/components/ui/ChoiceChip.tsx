import { Chips, type ChipsProps } from '@admiral-ds/react-ui';
import { Check } from './icons';

type ChoiceChipProps = Pick<ChipsProps, 'children' | 'className' | 'dimension' | 'disabled' | 'iconStart' | 'onClick'> & {
  selected: boolean;
};

export function ChoiceChip({ selected, disabled, onClick, className = '', iconStart, ...props }: ChoiceChipProps) {
  return (
    <Chips
      {...props}
      role="button"
      aria-pressed={selected}
      aria-disabled={disabled}
      appearance="filled"
      className={`choice-chip ${className}`}
      iconStart={selected ? <Check size={16} aria-hidden /> : iconStart}
      selected={selected}
      disabled={disabled}
      onClick={disabled ? undefined : onClick}
      onKeyDown={(event) => {
        if (event.key === ' ') event.preventDefault();
      }}
    />
  );
}

import { TextInput } from '@admiral-ds/react-ui';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { createFamilyCategory, errorMessage, listFamilyCategories } from '../../api/client';
import type { ExpenseCategory } from '../../types';
import {
  ALL_CATEGORIES,
  CATEGORIES,
  familyCategories,
  replaceFamilyCategories,
} from '../../utils/categories';
import { Button } from './Button';
import { ChoiceChip } from './ChoiceChip';
import { Plus, Tag } from './icons';

export interface CategoryPickerProps {
  value: ExpenseCategory | null;
  onChange: (value: ExpenseCategory | null) => void;
  label?: string;
  /** Smaller chips for an optional refinement step */
  compact?: boolean;
  /** Label of an extra first option that clears the choice; without it a category must be picked */
  noneLabel?: string;
  /** Показывать только создание — для форм, где существующие категории уже выведены списком. */
  creationOnly?: boolean;
}

export function CategoryPicker({ value, onChange, label = 'Категория', compact, noneLabel, creationOnly }: CategoryPickerProps) {
  const dimension = compact ? 's' : 'm';
  const [keys, setKeys] = useState<ExpenseCategory[]>(() => [...ALL_CATEGORIES]);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void listFamilyCategories().then((definitions) => {
      if (!alive) return;
      replaceFamilyCategories(definitions);
      setKeys(familyCategories().map((item) => item.key));
    }).catch(() => {
      // Основная загрузка уже получила справочник; локальная ошибка не должна ломать форму.
    });
    return () => { alive = false; };
  }, []);

  const create = async () => {
    const normalized = name.trim().replace(/\s+/g, ' ');
    if (!normalized) {
      setError('Укажите название категории');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const category = await createFamilyCategory(normalized);
      setKeys([...ALL_CATEGORIES]);
      onChange(category.key);
      setName('');
      setCreating(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPending(false);
    }
  };

  const submitOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void create();
  };

  return (
    <fieldset>
      {label && <legend className="mb-2 text-sm font-medium text-ink-2">{label}</legend>}
      <div className="flex flex-wrap gap-2">
        {!creationOnly && noneLabel && (
          <ChoiceChip dimension={dimension}
            selected={value === null} onClick={() => onChange(null)}>
            {noneLabel}
          </ChoiceChip>
        )}
        {!creationOnly && keys.map((key) => {
          const { icon: Icon, label: name, color } = CATEGORIES[key];
          return (
            <ChoiceChip key={key} dimension={dimension}
              selected={value === key}
              iconStart={<Icon size={16} aria-hidden style={key.startsWith('custom:') ? { color } : undefined} />}
              onClick={() => onChange(key)}>
              {name}
            </ChoiceChip>
          );
        })}
        <ChoiceChip dimension={dimension} selected={creating}
          iconStart={creating ? <Tag size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
          onClick={() => { setCreating((shown) => !shown); setError(null); }}>
          Своя категория +
        </ChoiceChip>
      </div>
      {creating && (
        <div className="mt-3 flex flex-col gap-2 rounded-control bg-surface-muted p-3 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1">
            <TextInput
              autoFocus
              value={name}
              maxLength={30}
              aria-label="Название своей категории"
              placeholder="Например, Питомцы"
              status={error ? 'error' : undefined}
              onChange={(event) => { setName(event.target.value); setError(null); }}
              onKeyDown={submitOnEnter}
            />
            <div className="mt-1 flex justify-between gap-2 text-xs">
              <span className={error ? 'text-danger' : 'text-ink-3'} role={error ? 'alert' : undefined}>
                {error ?? 'Название увидят все участники семьи'}
              </span>
              <span className="shrink-0 tabular text-ink-3">{name.length}/30</span>
            </div>
          </div>
          <Button size="sm" loading={pending} disabled={!name.trim()} onClick={() => void create()}>
            Создать
          </Button>
        </div>
      )}
    </fieldset>
  );
}

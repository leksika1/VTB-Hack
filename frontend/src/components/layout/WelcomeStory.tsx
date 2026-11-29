import { T } from '@admiral-ds/react-ui';
import { Deposit } from '../ui/icons';
import { ProgressBar } from '../ui/ProgressBar';

/** Shared visual story for onboarding and bank-auth states. */
export function WelcomeStory() {
  return (
    <section className="welcome-story" aria-label="Семейный бюджет">
      <T as="h2" font="Header/H1" color="Special/Static White" className="welcome-story-title">
        Общий план для всей семьи
      </T>
      <T as="p" font="Body/Body 1 Long" color="Special/Static White" className="welcome-story-copy mt-3 max-w-sm">
        Общий счёт, взносы и платежи по расписанию.
      </T>
      <div className="welcome-goal" aria-label="Пример семейной цели">
        <div className="welcome-goal-heading">
          <span className="welcome-goal-icon"><Deposit size={26} aria-hidden /></span>
          <div>
            <T as="div" font="Caption/Caption 1" color="Neutral/Neutral 70">Цель демо-семьи</T>
            <T as="div" font="Subtitle/Subtitle 2">Стиральная машина</T>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-baseline gap-x-2">
          <T font="Header/H3">45 000 ₽</T>
          <T font="Body/Body 2 Short" color="Neutral/Neutral 70">из 60 000 ₽</T>
        </div>
        <div className="mt-3">
          <ProgressBar value={45_000} max={60_000} label="Накоплено на цель: 75%" />
        </div>
      </div>
    </section>
  );
}

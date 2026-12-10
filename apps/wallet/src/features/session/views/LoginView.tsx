import { useGewiswebPublicToken } from '@sudosos/api';
import { GewiswebSignInButton, LocalLoginForm } from '@sudosos/auth';
import { BeerMugMark, Button, Card, CardContent } from '@sudosos/ui';
import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import { useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { readNextParam } from '../../../layouts/route-access.pure';

const RAINING_MUGS = [
  { left: '4%', size: 'size-10', opacity: 'opacity-[0.14]', duration: '18s', delay: '-3s', staticTop: '14vh' },
  { left: '10%', size: 'size-8', opacity: 'opacity-[0.10]', duration: '23s', delay: '-15s', staticTop: '62vh' },
  { left: '15%', size: 'size-11', opacity: 'opacity-[0.16]', duration: '16s', delay: '-9s', staticTop: '44vh' },
  { left: '21%', size: 'size-9', opacity: 'opacity-[0.12]', duration: '21s', delay: '-1s', staticTop: '8vh' },
  { left: '27%', size: 'size-10', opacity: 'opacity-[0.14]', duration: '19s', delay: '-12s', staticTop: '72vh' },
  { left: '32%', size: 'size-7', opacity: 'opacity-[0.09]', duration: '25s', delay: '-6s', staticTop: '28vh' },
  { left: '38%', size: 'size-10', opacity: 'opacity-[0.13]', duration: '17s', delay: '-14s', staticTop: '82vh' },
  { left: '44%', size: 'size-8', opacity: 'opacity-[0.11]', duration: '22s', delay: '-4s', staticTop: '20vh' },
  { left: '49%', size: 'size-11', opacity: 'opacity-[0.15]', duration: '15s', delay: '-10s', staticTop: '66vh' },
  { left: '55%', size: 'size-9', opacity: 'opacity-[0.12]', duration: '20s', delay: '-17s', staticTop: '86vh' },
  { left: '61%', size: 'size-10', opacity: 'opacity-[0.13]', duration: '18s', delay: '-7s', staticTop: '38vh' },
  { left: '67%', size: 'size-8', opacity: 'opacity-[0.10]', duration: '24s', delay: '-2s', staticTop: '12vh' },
  { left: '72%', size: 'size-11', opacity: 'opacity-[0.15]', duration: '16s', delay: '-11s', staticTop: '68vh' },
  { left: '78%', size: 'size-9', opacity: 'opacity-[0.12]', duration: '21s', delay: '-5s', staticTop: '24vh' },
  { left: '84%', size: 'size-10', opacity: 'opacity-[0.14]', duration: '19s', delay: '-13s', staticTop: '74vh' },
  { left: '89%', size: 'size-8', opacity: 'opacity-[0.11]', duration: '22s', delay: '-8s', staticTop: '36vh' },
  { left: '94%', size: 'size-11', opacity: 'opacity-[0.16]', duration: '17s', delay: '-15s', staticTop: '54vh' },
  { left: '18%', size: 'size-8', opacity: 'opacity-[0.09]', duration: '26s', delay: '-19s', staticTop: '78vh' },
  { left: '63%', size: 'size-7', opacity: 'opacity-[0.09]', duration: '25s', delay: '-16s', staticTop: '58vh' },
  { left: '81%', size: 'size-10', opacity: 'opacity-[0.13]', duration: '18s', delay: '-10s', staticTop: '48vh' },
] as const;

export function LoginView() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const next = readNextParam(useLocation().searchStr);
  const { data: publicToken, isPending } = useGewiswebPublicToken();
  const [showLocal, setShowLocal] = useState(false);

  const hasGewisSso = Boolean(publicToken);
  const localExpanded = !isPending && (!hasGewisSso || showLocal);

  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
      >
        {RAINING_MUGS.map((mug, index) => (
          <div
            key={index}
            className="animate-sudosos-rain absolute top-0"
            style={
              {
                left: mug.left,
                animationDelay: mug.delay,
                '--rain-duration': mug.duration,
                '--rain-static-top': mug.staticTop,
              } as CSSProperties
            }
          >
            <BeerMugMark className={`${mug.size} ${mug.opacity}`} />
          </div>
        ))}
      </div>

      <div className="relative z-10 flex w-full flex-col items-center gap-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <BeerMugMark className="size-40 drop-shadow-[0_12px_28px_rgba(255,172,51,0.18)] sm:size-44" />
          <h1 className="text-3xl font-bold tracking-[-0.03em] text-foreground">
            {t('session.login.title')}
          </h1>
        </div>

        {!isPending ? (
          <div className="flex w-full max-w-sm flex-col gap-3">
            {hasGewisSso ? (
              <>
                <GewiswebSignInButton navigate={(href) => void navigate({ href })} next={next} />
                <Button
                  aria-expanded={showLocal}
                  className="w-full"
                  onClick={() => setShowLocal((open) => !open)}
                  size="lg"
                  variant="outline"
                >
                  <span>{t('session.login.localToggle')}</span>
                  <svg
                    aria-hidden="true"
                    className={`size-4 transition-transform duration-150 ${showLocal ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    viewBox="0 0 24 24"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                </Button>
              </>
            ) : null}

            {localExpanded ? (
              <Card
                className={`mt-1 w-full bg-card/95 backdrop-blur-xs ${hasGewisSso ? 'animate-sudosos-reveal' : ''}`}
              >
                <CardContent className="p-6">
                  <section aria-labelledby="local-login-title" className="flex flex-col gap-4">
                    <h2 className="text-base font-semibold text-foreground" id="local-login-title">
                      {t('session.login.local')}
                    </h2>
                    <LocalLoginForm submitVariant={hasGewisSso ? 'secondary' : 'primary'} />
                    <Button asChild className="min-h-10 self-center" size="sm" variant="link">
                      <Link to="/passwordreset">{t('session.login.forgotPassword')}</Link>
                    </Button>
                  </section>
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from '@sudosos/ui';

export const localLoginSchema = z.object({
  accountMail: z.string().email('Enter a valid account email'),
  password: z.string().min(1, 'Password is required'),
});

export type LocalLoginInput = z.infer<typeof localLoginSchema>;

export interface LoginCardProps {
  onGewisLogin: () => void;
  onLocalSubmit: (values: LocalLoginInput) => Promise<void> | void;
  isSubmitting?: boolean;
  errorMessage?: string | null;
}

export function LoginCard({
  onGewisLogin,
  onLocalSubmit,
  isSubmitting = false,
  errorMessage = null,
}: LoginCardProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LocalLoginInput>({
    resolver: zodResolver(localLoginSchema),
    defaultValues: { accountMail: '', password: '' },
  });

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>Sign in to SudoSOS</CardTitle>
        <CardDescription>Use your GEWIS account or a local SudoSOS account.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Button className="w-full" onClick={onGewisLogin} variant="primary">
          Sign in with GEWIS
        </Button>

        <div className="relative flex items-center py-1">
          <div className="flex-grow border-t border-border" />
          <span className="mx-3 text-xs uppercase text-muted-foreground">or local account</span>
          <div className="flex-grow border-t border-border" />
        </div>

        <form className="flex flex-col gap-3" onSubmit={handleSubmit(onLocalSubmit)}>
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-foreground" htmlFor="accountMail">
              Email
            </label>
            <Input
              autoComplete="email"
              id="accountMail"
              placeholder="admin@sudosos.nl"
              type="email"
              {...register('accountMail')}
            />
            {errors.accountMail ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.accountMail.message}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-foreground" htmlFor="password">
              Password
            </label>
            <Input
              autoComplete="current-password"
              id="password"
              type="password"
              {...register('password')}
            />
            {errors.password ? (
              <p className="text-xs text-destructive" role="alert">
                {errors.password.message}
              </p>
            ) : null}
          </div>

          {errorMessage ? (
            <p className="text-sm text-destructive" role="alert">
              {errorMessage}
            </p>
          ) : null}

          <Button className="w-full" disabled={isSubmitting} type="submit" variant="outline">
            {isSubmitting ? 'Signing in...' : 'Sign in locally'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export interface DemoAccountShortcut {
  readonly label: string;
  readonly email: string;
  readonly password: string;
}

export const environment = {
  production: true,
  demoAccounts: [] as readonly DemoAccountShortcut[]
};

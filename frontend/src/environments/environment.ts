export interface DemoAccountShortcut {
  readonly label: string;
  readonly email: string;
  readonly password: string;
}

export const environment = {
  production: false,
  demoAccounts: [
    { label: 'Comprador (Biblioteca + Favoritos)', email: 'buyer@tone.com', password: 'Buyer@123' },
    { label: 'Criador Aprovado (Estúdio + Vendas)', email: 'lucas@tone.com', password: 'Creator@123' },
    { label: 'Criador em Análise', email: 'pedro@tone.com', password: 'Creator@123' },
    { label: 'Administrador', email: 'admin@tone.com', password: 'Admin@123' }
  ] as readonly DemoAccountShortcut[]
};

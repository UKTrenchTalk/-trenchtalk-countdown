// Crisp inline SVG brand tiles for the wallets we list (no placeholder letters). All share one 40x40 tile.
const T = { rx: 10 };
function Tile({ size, children, label, bg, border }) {
  return (
    <svg className="tt-wallet-brand tt-wallet-mark" width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={label} style={{ width: size, height: size }}>
      <rect width="40" height="40" {...T} fill={bg} {...(border ? { stroke: border, strokeWidth: 1 } : {})} />
      {children}
    </svg>
  );
}

const MARKS = {
  Phantom: (size) => (
    <Tile size={size} label="Phantom" bg="#AB9FF2">
      <path fill="#fff" d="M9 28V21.5C9 14 14 8.5 20.8 8.5c7 0 11.7 5 11.7 12V28.5c0 1.5-1.2 2.5-2.5 1.8-1.5-.8-2.2-2.3-3.8-2.3-1.8 0-2.2 2.4-4.4 2.4s-2.4-2.4-4.3-2.4c-1.8 0-2.5 1.6-4.5 2.4C10.8 31.2 9 30 9 28Z" />
      <ellipse cx="22" cy="18" rx="1.5" ry="2.6" fill="#AB9FF2" />
      <ellipse cx="27.6" cy="18" rx="1.5" ry="2.6" fill="#AB9FF2" />
    </Tile>
  ),
  Solflare: (size) => (
    <Tile size={size} label="Solflare" bg="url(#tt-sf-g)">
      <defs><linearGradient id="tt-sf-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#FC7227" /><stop offset="1" stopColor="#FFC933" /></linearGradient></defs>
      <rect width="40" height="40" rx="10" fill="url(#tt-sf-g)" />
      <g stroke="#1B1B1F" strokeWidth="2.4" strokeLinecap="round">
        <path d="M20 7.5v4.2M20 28.3v4.2M7.5 20h4.2M28.3 20h4.2M11.2 11.2l3 3M25.8 25.8l3 3M28.8 11.2l-3 3M14.2 25.8l-3 3" />
      </g>
      <circle cx="20" cy="20" r="5.2" fill="#1B1B1F" />
    </Tile>
  ),
  Backpack: (size) => (
    <Tile size={size} label="Backpack" bg="#E33E3F">
      <path d="M16.5 12.5v-1.4a3.5 3.5 0 0 1 7 0v1.4" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
      <path fill="#fff" d="M12.5 15.6A3.6 3.6 0 0 1 16.1 12h7.8a3.6 3.6 0 0 1 3.6 3.6V30a2.5 2.5 0 0 1-2.5 2.5h-10A2.5 2.5 0 0 1 12.5 30V15.6Z" />
      <rect x="15.8" y="22.6" width="8.4" height="6.2" rx="1.6" fill="#E33E3F" />
      <path d="M15.8 19h8.4" stroke="#E33E3F" strokeWidth="1.8" strokeLinecap="round" />
    </Tile>
  ),
  MetaMask: (size) => (
    <Tile size={size} label="MetaMask" bg="#FFF3E6" border="#F3D9BC">
      <path fill="#E2761B" d="M8 8.5 18 16h4l10-7.5 1.5 10.7-2.4 7.6-5 3.4-3.6-.7h-5l-3.6.7-5-3.4-2.4-7.6L8 8.5Z" />
      <path fill="#E4761B" d="M8 8.5 18 16l-1.5 4.2-5.1 2.4L8 8.5ZM32 8.5 22 16l1.5 4.2 5.1 2.4L32 8.5Z" />
      <path fill="#F6851B" d="m16.5 20.2 3.5 2.3 3.5-2.3.9 6-4.4 3.1-4.4-3.1.9-6Z" />
      <path fill="#D7C1B3" d="m17.2 29.4 2.8-1.5 2.8 1.5-.5 2.5h-4.6l-.5-2.5Z" />
      <circle cx="16" cy="19.4" r="1.2" fill="#233447" /><circle cx="24" cy="19.4" r="1.2" fill="#233447" />
    </Tile>
  ),
  "Coinbase Wallet": (size) => (
    <Tile size={size} label="Coinbase Wallet" bg="#0052FF">
      <circle cx="20" cy="20" r="12" fill="#fff" />
      <rect x="14.8" y="14.8" width="10.4" height="10.4" rx="2.6" fill="#0052FF" />
    </Tile>
  )
};

export const hasWalletMark = (name) => Object.prototype.hasOwnProperty.call(MARKS, name);
export default function WalletMark({ name, size = 40 }) {
  const draw = MARKS[name];
  return draw ? draw(size) : null;
}

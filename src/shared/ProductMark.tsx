import productMarkUrl from "../../assets/branding/xizhou-app-icon.svg";

interface ProductMarkProps {
  className?: string;
}

export function ProductMark({ className }: ProductMarkProps) {
  return (
    <img
      className={className}
      src={productMarkUrl}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  );
}

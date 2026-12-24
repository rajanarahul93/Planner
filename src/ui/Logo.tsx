/** Hearthbloom mark: a hearth arch with a sprout in bloom. Same art as /public/logo.svg. */
export const Logo = ({ size = 36 }: { size?: number }) => (
  <img src="/logo.svg" width={size} height={size} alt="Hearthbloom" className="select-none" draggable={false} />
)

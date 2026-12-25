import logo from '../../../../resources/logo.svg'

export function Logo({ size }: { size: number }) {
  return <img className="logo" src={logo} width={size} height={size} alt="" draggable={false} />
}

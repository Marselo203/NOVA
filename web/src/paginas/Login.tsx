import { useState } from 'react'
import { useSesion } from '../auth'
import { Campo, ErrorApi, useAccion } from '../ui'

export default function Login() {
  const { entrar } = useSesion()
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const accion = useAccion()

  return (
    <main className="login">
      <form className="tarjeta" onSubmit={(e) => (e.preventDefault(), accion.ejecutar(() => entrar(usuario, clave)))}>
        <div className="marca">CITRIX</div>
        <p className="tenue" style={{ margin: 0, textAlign: 'center' }}>Inicia sesión para continuar</p>
        <Campo etiqueta="Usuario">
          <input autoFocus autoComplete="username" required value={usuario} onChange={(e) => setUsuario(e.target.value)} />
        </Campo>
        <Campo etiqueta="Contraseña">
          <input type="password" autoComplete="current-password" required value={clave} onChange={(e) => setClave(e.target.value)} />
        </Campo>
        <ErrorApi error={accion.error} />
        <button className="btn btn-primario" disabled={accion.enviando}>{accion.enviando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  )
}

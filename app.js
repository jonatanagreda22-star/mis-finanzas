'use strict';

/* =========================================================
   Mis Finanzas — los datos se guardan solo en este teléfono
   ========================================================= */

const CLAVE = 'misFinanzas.v1';
const CATEGORIAS = {
  gasto: ['Comida', 'Ocio', 'Transporte', 'Servicios', 'Salud', 'Hogar', 'Ropa', 'Educación', 'Otros'],
  ingreso: ['Sueldo', 'Trabajo extra', 'Ventas', 'Regalo', 'Otros'],
};

let datos = cargarDatos();
let pestana = 'inicio';
let mes = (() => { const d = new Date(); return { anio: d.getFullYear(), mes: d.getMonth() }; })();
let ed = null;                       // movimiento que se está editando
const personasAbiertas = new Set(); // tarjetas de personas expandidas

const $ = (sel) => document.querySelector(sel);

/* ---------- Datos ---------- */

function cargarDatos() {
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE));
    if (d && Array.isArray(d.movimientos)) return d;
  } catch (e) { /* datos dañados: empezar de cero */ }
  return { movimientos: [] };
}

function guardarDatos() {
  localStorage.setItem(CLAVE, JSON.stringify(datos));
}

function nuevoId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/* ---------- Utilidades ---------- */

const formatoNumero = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dinero = (n) => (n < 0 ? '-$' : '$') + formatoNumero.format(Math.abs(n));
const pad = (n) => String(n).padStart(2, '0');
const suma = (lista, fn) => lista.reduce((s, x) => s + fn(x), 0);

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function parsearMonto(texto) {
  const t = String(texto).trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function fechaHoy() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function fechaBonita(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}

function tituloMes() {
  const t = new Date(mes.anio, mes.mes, 1).toLocaleDateString('es', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const claveMes = () => `${mes.anio}-${pad(mes.mes + 1)}`;
const totalAportes = (m) => suma(m.aportes || [], (a) => a.monto);
const montoNeto = (m) => m.monto - totalAportes(m);

function cambiarMes(delta) {
  const d = new Date(mes.anio, mes.mes + delta, 1);
  mes = { anio: d.getFullYear(), mes: d.getMonth() };
  render();
}

/* ---------- Cálculos ---------- */

function movimientosDelMes() {
  const clave = claveMes();
  return datos.movimientos
    .filter((m) => m.fecha.slice(0, 7) === clave)
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.creado || 0) - (a.creado || 0));
}

function calcularResumen(lista) {
  const ingresos = lista.filter((m) => m.tipo === 'ingreso');
  const gastos = lista.filter((m) => m.tipo === 'gasto');
  const r = {
    ingresos: suma(ingresos, (m) => m.monto),
    gastosTotales: suma(gastos, (m) => m.monto),
    aportes: suma(gastos, totalAportes),
    gastosNetos: suma(gastos, montoNeto),
  };
  r.balance = r.ingresos - r.gastosNetos;
  const porCat = {};
  gastos.forEach((m) => { porCat[m.categoria] = (porCat[m.categoria] || 0) + montoNeto(m); });
  r.porCategoria = Object.entries(porCat).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  return r;
}

function calcularPersonas() {
  const mapa = new Map();
  datos.movimientos.filter((m) => m.tipo === 'gasto').forEach((m) => {
    (m.aportes || []).forEach((a) => {
      const clave = a.persona.trim().toLowerCase();
      if (!mapa.has(clave)) mapa.set(clave, { clave, persona: a.persona.trim(), total: 0, pendiente: 0, items: [] });
      const p = mapa.get(clave);
      p.total += a.monto;
      if (!a.pagado) p.pendiente += a.monto;
      p.items.push({ m, a });
    });
  });
  const lista = [...mapa.values()];
  lista.forEach((p) => p.items.sort((x, y) => y.m.fecha.localeCompare(x.m.fecha)));
  return lista.sort((x, y) => y.pendiente - x.pendiente || y.total - x.total);
}

function nombresConocidos() {
  return calcularPersonas().map((p) => p.persona);
}

/* ---------- Vistas principales ---------- */

function render() {
  document.querySelectorAll('.navegacion button').forEach((b) => {
    b.classList.toggle('activa', b.dataset.pestana === pestana);
  });
  $('#fab').hidden = pestana !== 'inicio';
  const vistas = { inicio: vistaInicio, resumen: vistaResumen, personas: vistaPersonas };
  $('#contenido').innerHTML = vistas[pestana]();
}

const selectorMes = () => `
  <div class="selector-mes">
    <button data-accion="mes-anterior" aria-label="Mes anterior">‹</button>
    <span>${tituloMes()}</span>
    <button data-accion="mes-siguiente" aria-label="Mes siguiente">›</button>
  </div>`;

function vistaInicio() {
  const lista = movimientosDelMes();
  const r = calcularResumen(lista);
  let h = selectorMes() + `
    <div class="tarjeta">
      <div class="etiqueta">Balance del mes</div>
      <div class="grande ${r.balance >= 0 ? 'positivo' : 'negativo'}">${dinero(r.balance)}</div>
      <div class="fila">
        <div><div class="etiqueta">Ingresos</div><div class="positivo">${dinero(r.ingresos)}</div></div>
        <div class="derecha"><div class="etiqueta">Gastos (tu parte)</div><div class="negativo">${dinero(r.gastosNetos)}</div></div>
      </div>
      ${r.aportes > 0 ? `<div class="nota">Otras personas te ayudaron con ${dinero(r.aportes)}</div>` : ''}
    </div>`;
  if (!lista.length) {
    h += '<p class="vacio">No hay movimientos este mes.<br>Toca + para agregar uno.</p>';
  } else {
    h += '<ul class="lista">' + lista.map(filaMovimiento).join('') + '</ul>';
  }
  return h;
}

function filaMovimiento(m) {
  const gasto = m.tipo === 'gasto';
  const conAyuda = gasto && m.aportes && m.aportes.length > 0;
  return `
    <li data-accion="editar" data-id="${esc(m.id)}">
      <div>
        <div class="titulo">${esc(m.categoria)}</div>
        <div class="detalle">${fechaBonita(m.fecha)}${m.nota ? ' · ' + esc(m.nota) : ''}</div>
        ${conAyuda ? `<div class="detalle">Te ayudó: ${m.aportes.map((a) => `${esc(a.persona)} (${dinero(a.monto)})`).join(', ')}</div>` : ''}
      </div>
      <div class="monto">
        <div class="${gasto ? 'negativo' : 'positivo'}">${gasto ? '-' : '+'}${dinero(montoNeto(m))}</div>
        ${conAyuda ? `<div class="detalle">de ${dinero(m.monto)}</div>` : ''}
      </div>
    </li>`;
}

function vistaResumen() {
  const r = calcularResumen(movimientosDelMes());
  const maximo = r.porCategoria.length ? r.porCategoria[0][1] : 0;
  const dato = (t, v, clase = '') => `<div class="dato ${clase}"><span>${t}</span><span>${dinero(v)}</span></div>`;
  let h = selectorMes() + `
    <div class="tarjeta">
      ${dato('Ingresos', r.ingresos, 'positivo')}
      ${dato('Gastos totales', r.gastosTotales)}
      ${dato('Te ayudaron con', r.aportes)}
      ${dato('Tu gasto real', r.gastosNetos, 'negativo')}
      ${dato('Balance', r.balance, 'total ' + (r.balance >= 0 ? 'positivo' : 'negativo'))}
    </div>
    <h2>Tu gasto real por categoría</h2>`;
  if (!r.porCategoria.length) {
    h += '<p class="vacio">Sin gastos este mes.</p>';
  } else {
    h += r.porCategoria.map(([cat, valor]) => {
      const pct = r.gastosNetos > 0 ? Math.round((valor / r.gastosNetos) * 100) : 0;
      const ancho = maximo > 0 ? (valor / maximo) * 100 : 0;
      return `
        <div class="barra-cat">
          <div class="fila"><span>${esc(cat)}</span><span>${dinero(valor)} (${pct}%)</span></div>
          <div class="pista"><div class="relleno" style="width:${ancho.toFixed(1)}%"></div></div>
        </div>`;
    }).join('');
  }
  h += `
    <h2>Respaldo de datos</h2>
    <p class="nota" style="margin:0 16px">Tus datos solo están en este teléfono. Guarda un respaldo de vez en cuando.</p>
    <div class="botones-respaldo">
      <button class="boton-secundario" data-accion="exportar">Guardar respaldo</button>
      <button class="boton-secundario" data-accion="importar">Restaurar respaldo</button>
    </div>`;
  return h;
}

function vistaPersonas() {
  const personas = calcularPersonas();
  const totalPendiente = suma(personas, (p) => p.pendiente);
  let h = `<h2>Quién te ha ayudado (todo el historial)</h2>`;
  if (totalPendiente > 0) {
    h += `<p class="negativo" style="margin:0 16px 8px;font-weight:600">En total te deben ${dinero(totalPendiente)}</p>`;
  }
  if (!personas.length) {
    return h + `<p class="vacio">Todavía nadie te ha ayudado a pagar.<br>Cuando registres un gasto, toca
      "Agregar persona" para anotar con cuánto te ayudaron.</p>`;
  }
  h += personas.map((p) => {
    const abierta = personasAbiertas.has(p.clave);
    const veces = p.items.length === 1 ? '1 vez' : `${p.items.length} veces`;
    return `
      <div class="tarjeta">
        <div class="fila persona-cabecera" data-accion="toggle-persona" data-clave="${esc(p.clave)}">
          <div>
            <div class="titulo">${esc(p.persona)}</div>
            <div class="detalle">${veces} · toca para ${abierta ? 'ocultar' : 'ver'}</div>
          </div>
          <div class="derecha">
            <div>Aportó ${dinero(p.total)}</div>
            ${p.pendiente > 0 ? `<div class="negativo">Te debe ${dinero(p.pendiente)}</div>` : ''}
          </div>
        </div>
        ${abierta ? `<div class="persona-items">${p.items.map(({ m, a }) => `
          <div class="persona-item">
            <div>
              <div>${esc(m.categoria)} · ${dinero(a.monto)}</div>
              <div class="detalle">${fechaBonita(m.fecha)}${m.nota ? ' · ' + esc(m.nota) : ''}</div>
            </div>
            <label class="check">Pagado
              <input type="checkbox" data-accion="pagado" data-mov="${esc(m.id)}" data-aporte="${esc(a.id)}" ${a.pagado ? 'checked' : ''}>
            </label>
          </div>`).join('')}</div>` : ''}
      </div>`;
  }).join('');
  return h;
}

/* ---------- Editor de movimientos ---------- */

function abrirEditor(id) {
  const m = id ? datos.movimientos.find((x) => x.id === id) : null;
  ed = m
    ? {
        id: m.id, tipo: m.tipo, monto: String(m.monto), categoria: m.categoria, fecha: m.fecha, nota: m.nota || '',
        creado: m.creado,
        aportes: (m.aportes || []).map((a) => ({ persona: a.persona, monto: String(a.monto), pagado: a.pagado })),
      }
    : { id: null, tipo: 'gasto', monto: '', categoria: CATEGORIAS.gasto[0], fecha: fechaHoy(), nota: '', aportes: [] };
  history.pushState({ editor: true }, '');
  renderEditor();
  $('#editor').hidden = false;
  $('#editor').scrollTop = 0;
  document.body.classList.add('editando');
  if (!id) setTimeout(() => { const i = $('#editor [data-campo="monto"]'); if (i) i.focus(); }, 50);
}

function cerrarEditor(desdeHistorial) {
  ed = null;
  $('#editor').hidden = true;
  $('#editor').innerHTML = '';
  document.body.classList.remove('editando');
  if (!desdeHistorial && history.state && history.state.editor) history.back();
  render();
}

function renderEditor() {
  const e = ed;
  const gasto = e.tipo === 'gasto';
  $('#editor').innerHTML = `
    <header class="barra-superior">
      <button class="icono-btn" data-ed="cerrar" aria-label="Volver">←</button>
      <h1>${e.id ? 'Editar' : 'Nuevo'} movimiento</h1>
      ${e.id ? '<button class="icono-btn" data-ed="eliminar" aria-label="Eliminar">🗑</button>' : ''}
    </header>
    <div class="formulario">
      <div class="chips">
        ${['gasto', 'ingreso'].map((t) => `<button class="chip ${e.tipo === t ? 'activo' : ''}" data-ed="tipo" data-valor="${t}">${t === 'gasto' ? 'Gasto' : 'Ingreso'}</button>`).join('')}
      </div>

      <label class="campo">
        <span>${gasto ? 'Monto total del gasto' : 'Monto'}</span>
        <div class="con-prefijo"><b>$</b><input data-campo="monto" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(e.monto)}"></div>
      </label>

      <div class="etiqueta">Categoría</div>
      <div class="chips">
        ${CATEGORIAS[e.tipo].map((c) => `<button class="chip ${e.categoria === c ? 'activo' : ''}" data-ed="categoria" data-valor="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>

      <label class="campo"><span>Fecha</span><input type="date" data-campo="fecha" value="${esc(e.fecha)}"></label>
      <label class="campo"><span>Nota (opcional)</span><input data-campo="nota" maxlength="100" autocomplete="off" value="${esc(e.nota)}"></label>

      ${gasto ? seccionAportes() : ''}

      <p class="error" id="error"></p>
      <button class="boton-principal" data-ed="guardar">Guardar</button>
    </div>`;
}

function seccionAportes() {
  return `
    <hr>
    <h2>¿Alguien te ayudó a pagar?</h2>
    ${ed.aportes.map((a, i) => `
      <div class="tarjeta aporte">
        <div class="fila">
          <label class="campo crece"><span>Persona</span>
            <input data-aporte="${i}" data-campo="persona" list="nombres" autocomplete="off" value="${esc(a.persona)}">
          </label>
          <button class="icono-btn" data-ed="quitar" data-indice="${i}" aria-label="Quitar persona">✕</button>
        </div>
        <label class="campo"><span>Con cuánto ayudó</span>
          <div class="con-prefijo"><b>$</b><input data-aporte="${i}" data-campo="monto" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(a.monto)}"></div>
        </label>
        <label class="check">
          <input type="checkbox" data-aporte="${i}" data-campo="pagado" ${a.pagado ? 'checked' : ''}>
          Ya me lo dio (si no, queda como deuda)
        </label>
      </div>`).join('')}
    <button class="boton-texto" data-ed="agregar">+ Agregar persona</button>
    <datalist id="nombres">${nombresConocidos().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="tarjeta calculo" id="calculo">${textoCalculo()}</div>`;
}

function textoCalculo() {
  if (!ed || ed.tipo !== 'gasto' || !ed.aportes.length) return '';
  const total = parsearMonto(ed.monto) || 0;
  const ayuda = suma(ed.aportes, (a) => parsearMonto(a.monto) || 0);
  return `Total: ${dinero(total)}<br>Te ayudaron con: ${dinero(ayuda)}<br><b>Tu gasto real: ${dinero(total - ayuda)}</b>`;
}

function guardarMovimiento() {
  const total = parsearMonto(ed.monto);
  const gasto = ed.tipo === 'gasto';
  const aportes = gasto ? ed.aportes : [];
  const ayuda = suma(aportes, (a) => parsearMonto(a.monto) || 0);

  let error = '';
  if (total === null || total <= 0) error = 'Escribe un monto válido mayor a 0.';
  else if (!/^\d{4}-\d{2}-\d{2}$/.test(ed.fecha)) error = 'Elige una fecha.';
  else if (aportes.some((a) => !a.persona.trim())) error = 'Escribe el nombre de cada persona.';
  else if (aportes.some((a) => !(parsearMonto(a.monto) > 0))) error = 'Escribe con cuánto ayudó cada persona.';
  else if (ayuda > total + 0.001) error = 'La ayuda no puede ser mayor que el total.';
  if (error) { $('#error').textContent = error; return; }

  const mov = {
    id: ed.id || nuevoId(),
    tipo: ed.tipo,
    monto: total,
    categoria: ed.categoria,
    fecha: ed.fecha,
    nota: ed.nota.trim(),
    creado: ed.creado || Date.now(),
    aportes: aportes.map((a) => ({ id: nuevoId(), persona: a.persona.trim(), monto: parsearMonto(a.monto), pagado: a.pagado })),
  };
  const i = datos.movimientos.findIndex((m) => m.id === mov.id);
  if (i >= 0) datos.movimientos[i] = mov; else datos.movimientos.push(mov);
  guardarDatos();

  // Mostrar el mes del movimiento guardado
  const [a, m] = mov.fecha.split('-').map(Number);
  mes = { anio: a, mes: m - 1 };
  pestana = 'inicio';
  cerrarEditor(false);
}

/* ---------- Respaldo ---------- */

function exportarRespaldo() {
  const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mis-finanzas-respaldo-${fechaHoy()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importarRespaldo(archivo) {
  const lector = new FileReader();
  lector.onload = () => {
    try {
      const d = JSON.parse(lector.result);
      if (!d || !Array.isArray(d.movimientos)) throw new Error('formato');
      const n = d.movimientos.length;
      if (!confirm(`El respaldo tiene ${n} movimientos. Esto REEMPLAZA los datos actuales. ¿Continuar?`)) return;
      datos = d;
      guardarDatos();
      render();
      alert('Respaldo restaurado.');
    } catch (e) {
      alert('Ese archivo no es un respaldo válido de Mis Finanzas.');
    }
  };
  lector.readAsText(archivo);
}

/* ---------- Eventos ---------- */

document.querySelector('.navegacion').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pestana]');
  if (!b) return;
  pestana = b.dataset.pestana;
  render();
  window.scrollTo(0, 0);
});

$('#fab').addEventListener('click', () => abrirEditor(null));

$('#contenido').addEventListener('click', (e) => {
  const el = e.target.closest('[data-accion]');
  if (!el) return;
  switch (el.dataset.accion) {
    case 'mes-anterior': cambiarMes(-1); break;
    case 'mes-siguiente': cambiarMes(1); break;
    case 'editar': abrirEditor(el.dataset.id); break;
    case 'exportar': exportarRespaldo(); break;
    case 'importar': $('#archivo-respaldo').click(); break;
    case 'toggle-persona': {
      const c = el.dataset.clave;
      if (personasAbiertas.has(c)) personasAbiertas.delete(c); else personasAbiertas.add(c);
      render();
      break;
    }
  }
});

$('#contenido').addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.accion !== 'pagado') return;
  const m = datos.movimientos.find((x) => x.id === el.dataset.mov);
  const a = m && m.aportes.find((x) => x.id === el.dataset.aporte);
  if (!a) return;
  a.pagado = el.checked;
  guardarDatos();
  render();
});

$('#archivo-respaldo').addEventListener('change', (e) => {
  const archivo = e.target.files[0];
  if (archivo) importarRespaldo(archivo);
  e.target.value = '';
});

$('#editor').addEventListener('click', (e) => {
  const el = e.target.closest('[data-ed]');
  if (!el || !ed) return;
  switch (el.dataset.ed) {
    case 'cerrar': cerrarEditor(false); break;
    case 'guardar': guardarMovimiento(); break;
    case 'tipo':
      ed.tipo = el.dataset.valor;
      if (!CATEGORIAS[ed.tipo].includes(ed.categoria)) ed.categoria = CATEGORIAS[ed.tipo][0];
      renderEditor();
      break;
    case 'categoria':
      ed.categoria = el.dataset.valor;
      renderEditor();
      break;
    case 'agregar':
      ed.aportes.push({ persona: '', monto: '', pagado: true });
      renderEditor();
      { const i = document.querySelectorAll('#editor [data-campo="persona"]'); if (i.length) i[i.length - 1].focus(); }
      break;
    case 'quitar':
      ed.aportes.splice(Number(el.dataset.indice), 1);
      renderEditor();
      break;
    case 'eliminar':
      if (confirm('¿Eliminar este movimiento? También se borrarán las personas que ayudaron en él.')) {
        datos.movimientos = datos.movimientos.filter((m) => m.id !== ed.id);
        guardarDatos();
        cerrarEditor(false);
      }
      break;
  }
});

function alEditarCampo(e) {
  const el = e.target;
  const campo = el.dataset.campo;
  if (!campo || !ed) return;
  const valor = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.aporte !== undefined) ed.aportes[Number(el.dataset.aporte)][campo] = valor;
  else ed[campo] = valor;
  const calculo = $('#calculo');
  if (calculo) calculo.innerHTML = textoCalculo();
}
$('#editor').addEventListener('input', alEditarCampo);
$('#editor').addEventListener('change', alEditarCampo);

// Botón "atrás" de Android cierra el editor
window.addEventListener('popstate', () => { if (ed) cerrarEditor(true); });

/* ---------- Inicio ---------- */

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js');
}
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist(); // pide al navegador no borrar los datos
}

render();

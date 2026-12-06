/* ==========================================================
   Reproductor de lectura en voz alta
   Usa la síntesis de voz del navegador (Web Speech API).
   Lee el texto marcado con data-leer, capítulo por capítulo.
   ========================================================== */
(function () {
  "use strict";

  // ----------------------------------------------------------
  // Referencias a elementos de la página
  // ----------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const sintesis = window.speechSynthesis;

  const ui = {
    play: $("btn-play"),
    usoPlay: $("uso-play"),
    stop: $("btn-stop"),
    capAnt: $("btn-cap-ant"),
    capSig: $("btn-cap-sig"),
    atras: $("btn-atras"),
    adelante: $("btn-adelante"),
    menos5: $("btn-menos5"),
    menos10: $("btn-menos10"),
    mas5: $("btn-mas5"),
    mas10: $("btn-mas10"),
    voz: $("sel-voz"),
    velocidad: $("sel-velocidad"),
    capitulo: $("sel-capitulo"),
    barra: $("rep-barra"),
    relleno: $("rep-relleno"),
    actual: $("rep-actual"),
    total: $("rep-total"),
    nombreCap: $("rep-capitulo"),
    icono: $("rep-icono"),
    aviso: $("rep-aviso"),
    menu: $("menu-capitulos"),
    escucharTodo: $("btn-escuchar-todo"),
  };

  // Palabras por segundo a velocidad 1× (≈155 palabras por minuto)
  const PALABRAS_POR_SEGUNDO = 2.6;

  // ----------------------------------------------------------
  // Construir capítulos y fragmentos de lectura
  // Cada párrafo se divide en frases cortas: así la voz no se
  // corta en Chrome y se puede saltar con precisión.
  // ----------------------------------------------------------
  const capitulos = [];
  const fragmentos = [];
  let palabrasTotales = 0;

  function contarPalabras(texto) {
    return texto.split(/\s+/).filter(Boolean).length;
  }

  function dividirEnFrases(texto) {
    const frases = texto.match(/[^.!?;:]+[.!?;:]*/g) || [texto];
    const resultado = [];
    frases.forEach((frase) => {
      frase = frase.trim();
      if (!frase) return;
      // Frases muy largas se parten en las comas
      if (frase.length > 220) {
        let trozo = "";
        frase.split(/(?<=,)\s+/).forEach((parte) => {
          if ((trozo + " " + parte).length > 200 && trozo) {
            resultado.push(trozo.trim());
            trozo = parte;
          } else {
            trozo += " " + parte;
          }
        });
        if (trozo.trim()) resultado.push(trozo.trim());
      } else {
        resultado.push(frase);
      }
    });
    return resultado;
  }

  document.querySelectorAll("section[data-capitulo]").forEach((seccion, indiceCap) => {
    const capitulo = {
      nombre: seccion.dataset.capitulo,
      icono: seccion.dataset.icono || "i-libro",
      seccion: seccion,
      primerFragmento: fragmentos.length,
      inicioPalabras: palabrasTotales,
    };

    seccion.querySelectorAll("[data-leer]").forEach((el) => {
      const texto = el.textContent.replace(/\s+/g, " ").trim();
      if (!texto) return;
      el.dataset.parrafo = fragmentos.length; // índice del primer fragmento del párrafo
      dividirEnFrases(texto).forEach((frase) => {
        const palabras = contarPalabras(frase);
        fragmentos.push({
          texto: frase,
          el: el,
          capitulo: indiceCap,
          palabras: palabras,
          inicio: palabrasTotales,
        });
        palabrasTotales += palabras;
      });
    });

    capitulos.push(capitulo);

    // Botón "escuchar este capítulo" junto al título
    const cabecera = seccion.querySelector(".cabecera-capitulo");
    if (cabecera) {
      const boton = document.createElement("button");
      boton.type = "button";
      boton.className = "boton-capitulo";
      boton.title = "Escuchar este capítulo";
      boton.setAttribute("aria-label", "Escuchar: " + capitulo.nombre);
      boton.innerHTML = '<svg aria-hidden="true"><use href="#r-play"/></svg>';
      boton.addEventListener("click", () => irA(capitulo.primerFragmento, true));
      cabecera.appendChild(boton);
    }

    // Menú de la página y selector del reproductor
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = "#" + seccion.id;
    a.textContent = capitulo.nombre;
    li.appendChild(a);
    ui.menu.appendChild(li);

    const opcion = document.createElement("option");
    opcion.value = indiceCap;
    opcion.textContent = (indiceCap + 1) + ". " + capitulo.nombre;
    ui.capitulo.appendChild(opcion);
  });

  // Marcas de capítulo sobre la barra de progreso
  capitulos.forEach((cap, i) => {
    if (i === 0) return;
    const marca = document.createElement("span");
    marca.className = "rep-marca";
    marca.style.left = (cap.inicioPalabras / palabrasTotales) * 100 + "%";
    ui.barra.appendChild(marca);
  });

  // ----------------------------------------------------------
  // Estado del reproductor
  // ----------------------------------------------------------
  let indice = 0;            // fragmento actual
  let estado = "detenido";   // detenido | reproduciendo | pausado
  let turno = 0;             // invalida eventos de lecturas anteriores
  let palabrasDentro = 0;    // avance dentro del fragmento (onboundary)
  let voces = [];
  let elementoMarcado = null;

  function velocidad() {
    return parseFloat(ui.velocidad.value) || 1;
  }

  function segundosDePalabras(palabras) {
    return palabras / (PALABRAS_POR_SEGUNDO * velocidad());
  }

  function formatoTiempo(segundos) {
    segundos = Math.max(0, Math.round(segundos));
    const m = Math.floor(segundos / 60);
    const s = String(segundos % 60).padStart(2, "0");
    return m + ":" + s;
  }

  // ----------------------------------------------------------
  // Pantalla: tiempo, barra, capítulo y resaltado
  // ----------------------------------------------------------
  function actualizarPantalla() {
    const frag = fragmentos[indice];
    const palabrasHechas = frag ? frag.inicio + Math.min(palabrasDentro, frag.palabras) : 0;
    const porcentaje = palabrasTotales ? (palabrasHechas / palabrasTotales) * 100 : 0;

    ui.relleno.style.width = porcentaje + "%";
    ui.barra.setAttribute("aria-valuenow", Math.round(porcentaje));
    ui.actual.textContent = formatoTiempo(segundosDePalabras(palabrasHechas));
    ui.total.textContent = formatoTiempo(segundosDePalabras(palabrasTotales));

    if (frag) {
      const cap = capitulos[frag.capitulo];
      ui.nombreCap.textContent = cap.nombre;
      ui.icono.querySelector("use").setAttribute("href", "#" + cap.icono);
      ui.capitulo.value = frag.capitulo;
    }

    const reproduciendo = estado === "reproduciendo";
    ui.usoPlay.setAttribute("href", reproduciendo ? "#r-pausa" : "#r-play");
    ui.play.title = reproduciendo ? "Pausar" : "Reproducir";
    ui.play.setAttribute("aria-label", ui.play.title);
  }

  function marcar(el, desplazar) {
    if (elementoMarcado === el) return;
    if (elementoMarcado) elementoMarcado.classList.remove("leyendo");
    elementoMarcado = el;
    if (!el) return;
    el.classList.add("leyendo");
    if (desplazar) {
      const r = el.getBoundingClientRect();
      const alturaReproductor = document.querySelector(".reproductor").offsetHeight;
      if (r.top < 0 || r.bottom > window.innerHeight - alturaReproductor) {
        el.scrollIntoView({ block: "center", behavior: "smooth" });
      }
    }
  }

  // ----------------------------------------------------------
  // Lectura
  // ----------------------------------------------------------
  function leerFragmento() {
    const frag = fragmentos[indice];
    if (!frag) { detener(true); return; }

    const miTurno = ++turno;
    palabrasDentro = 0;
    marcar(frag.el, true);
    actualizarPantalla();

    const voz = new SpeechSynthesisUtterance(frag.texto);
    const elegida = voces[parseInt(ui.voz.value, 10)];
    if (elegida) { voz.voice = elegida; voz.lang = elegida.lang; }
    else { voz.lang = "es-MX"; }
    voz.rate = velocidad();

    voz.onboundary = (e) => {
      if (miTurno !== turno || e.name === "sentence") return;
      palabrasDentro = contarPalabras(frag.texto.slice(0, e.charIndex));
      actualizarPantalla();
    };
    voz.onend = () => {
      if (miTurno !== turno || estado !== "reproduciendo") return;
      indice++;
      leerFragmento();
    };
    voz.onerror = (e) => {
      if (miTurno !== turno) return;
      if (e.error === "interrupted" || e.error === "canceled") return;
      indice++;
      leerFragmento();
    };

    sintesis.speak(voz);
  }

  function reproducir() {
    if (!sintesis) return;
    if (estado === "pausado" && sintesis.paused) {
      estado = "reproduciendo";
      sintesis.resume();
      // Algunos navegadores no reanudan: si en un momento no habla, se relee la frase
      setTimeout(() => {
        if (estado === "reproduciendo" && !sintesis.speaking) leerFragmento();
      }, 400);
    } else {
      estado = "reproduciendo";
      sintesis.cancel();
      leerFragmento();
    }
    actualizarPantalla();
  }

  function pausar() {
    if (estado !== "reproduciendo") return;
    estado = "pausado";
    sintesis.pause();
    actualizarPantalla();
  }

  function detener(alFinal) {
    turno++;
    estado = "detenido";
    sintesis && sintesis.cancel();
    if (alFinal) { indice = 0; palabrasDentro = 0; }
    marcar(null);
    actualizarPantalla();
  }

  // Ir a un fragmento; si se estaba escuchando, sigue leyendo desde ahí
  function irA(nuevo, forzarLectura) {
    indice = Math.max(0, Math.min(fragmentos.length - 1, nuevo));
    palabrasDentro = 0;
    const seguir = forzarLectura || estado === "reproduciendo";
    turno++;
    sintesis && sintesis.cancel();
    if (seguir) {
      estado = "reproduciendo";
      // Pequeña espera para que cancel() termine antes de hablar de nuevo
      setTimeout(leerFragmento, 60);
    } else {
      estado = "detenido";
      marcar(fragmentos[indice].el, true);
    }
    actualizarPantalla();
  }

  function fragmentoEnPalabra(palabra) {
    palabra = Math.max(0, Math.min(palabrasTotales - 1, palabra));
    let i = 0;
    while (i < fragmentos.length - 1 && fragmentos[i + 1].inicio <= palabra) i++;
    return i;
  }

  function saltarMinutos(minutos) {
    const frag = fragmentos[indice];
    const palabraActual = frag.inicio + palabrasDentro;
    const desplazamiento = minutos * 60 * PALABRAS_POR_SEGUNDO * velocidad();
    irA(fragmentoEnPalabra(palabraActual + desplazamiento));
  }

  function saltarParrafo(direccion) {
    const actual = fragmentos[indice];
    let i = indice;
    if (direccion > 0) {
      while (i < fragmentos.length - 1 && fragmentos[i].el === actual.el) i++;
    } else {
      // Primero al inicio del párrafo actual; si ya estás ahí, al anterior
      const inicioParrafo = parseInt(actual.el.dataset.parrafo, 10);
      if (indice > inicioParrafo && palabrasDentro + (indice - inicioParrafo) > 0) {
        i = inicioParrafo;
      } else if (i > 0) {
        i = parseInt(fragmentos[i - 1].el.dataset.parrafo, 10);
      }
    }
    irA(i);
  }

  function saltarCapitulo(direccion) {
    const capActual = fragmentos[indice].capitulo;
    let destino = capActual + direccion;
    // "Anterior" con el capítulo ya avanzado regresa a su inicio
    if (direccion < 0 && indice > capitulos[capActual].primerFragmento + 1) destino = capActual;
    destino = Math.max(0, Math.min(capitulos.length - 1, destino));
    irA(capitulos[destino].primerFragmento);
  }

  // ----------------------------------------------------------
  // Voces: primero las de español (México, luego otras)
  // ----------------------------------------------------------
  function cargarVoces() {
    const anterior = voces[parseInt(ui.voz.value, 10)];
    const todas = sintesis.getVoices();
    const puntaje = (v) => {
      const l = v.lang.toLowerCase();
      if (l === "es-mx") return 0;
      if (l === "es-us" || l === "es-419") return 1;
      if (l.startsWith("es")) return 2;
      return 3;
    };
    voces = todas.slice().sort((a, b) => puntaje(a) - puntaje(b) || a.name.localeCompare(b.name));

    ui.voz.innerHTML = "";
    let grupoEs = null, grupoOtras = null;
    voces.forEach((v, i) => {
      const op = document.createElement("option");
      op.value = i;
      op.textContent = v.name.replace(/^(Microsoft|Google)\s+/, "") + " (" + v.lang + ")";
      if (v.lang.toLowerCase().startsWith("es")) {
        grupoEs = grupoEs || Object.assign(document.createElement("optgroup"), { label: "Español" });
        grupoEs.appendChild(op);
      } else {
        grupoOtras = grupoOtras || Object.assign(document.createElement("optgroup"), { label: "Otros idiomas" });
        grupoOtras.appendChild(op);
      }
    });
    if (grupoEs) ui.voz.appendChild(grupoEs);
    if (grupoOtras) ui.voz.appendChild(grupoOtras);
    if (!voces.length) {
      ui.voz.innerHTML = '<option value="-1">Voz predeterminada</option>';
    }

    // Recordar la voz elegida
    let guardada = null;
    try { guardada = localStorage.getItem("habitos-voz"); } catch (e) {}
    const buscada = anterior ? anterior.name : guardada;
    const idx = voces.findIndex((v) => v.name === buscada);
    ui.voz.value = idx >= 0 ? idx : 0;
  }

  // ----------------------------------------------------------
  // Eventos
  // ----------------------------------------------------------
  if (!sintesis || typeof SpeechSynthesisUtterance === "undefined") {
    ui.aviso.classList.remove("oculto");
    document.querySelectorAll(".rep-btn, .rep-select, .boton-capitulo, .boton-escuchar").forEach((b) => (b.disabled = true));
    actualizarPantalla();
    return;
  }

  cargarVoces();
  if ("onvoiceschanged" in sintesis) sintesis.addEventListener("voiceschanged", cargarVoces);

  ui.play.addEventListener("click", () => (estado === "reproduciendo" ? pausar() : reproducir()));
  ui.stop.addEventListener("click", () => detener(false));
  ui.escucharTodo.addEventListener("click", () => irA(0, true));
  ui.capAnt.addEventListener("click", () => saltarCapitulo(-1));
  ui.capSig.addEventListener("click", () => saltarCapitulo(1));
  ui.atras.addEventListener("click", () => saltarParrafo(-1));
  ui.adelante.addEventListener("click", () => saltarParrafo(1));
  ui.menos5.addEventListener("click", () => saltarMinutos(-5));
  ui.menos10.addEventListener("click", () => saltarMinutos(-10));
  ui.mas5.addEventListener("click", () => saltarMinutos(5));
  ui.mas10.addEventListener("click", () => saltarMinutos(10));

  ui.capitulo.addEventListener("change", () => {
    irA(capitulos[parseInt(ui.capitulo.value, 10)].primerFragmento);
  });

  ui.voz.addEventListener("change", () => {
    const v = voces[parseInt(ui.voz.value, 10)];
    try { if (v) localStorage.setItem("habitos-voz", v.name); } catch (e) {}
    if (estado === "reproduciendo") irA(indice); // la voz nueva empieza en la frase actual
  });

  ui.velocidad.addEventListener("change", () => {
    if (estado === "reproduciendo") irA(indice);
    actualizarPantalla();
  });

  // Clic en la barra: ir a ese punto
  function irAPorcentaje(p) {
    irA(fragmentoEnPalabra(Math.floor(p * palabrasTotales)));
  }
  ui.barra.addEventListener("click", (e) => {
    const r = ui.barra.getBoundingClientRect();
    irAPorcentaje((e.clientX - r.left) / r.width);
  });
  ui.barra.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { saltarParrafo(1); e.preventDefault(); }
    if (e.key === "ArrowLeft") { saltarParrafo(-1); e.preventDefault(); }
  });

  // Doble clic en un párrafo: escuchar desde ahí
  document.querySelectorAll("[data-leer]").forEach((el) => {
    el.addEventListener("dblclick", () => {
      window.getSelection && window.getSelection().removeAllRanges();
      irA(parseInt(el.dataset.parrafo, 10), true);
    });
  });

  // Atajos de teclado: espacio = reproducir/pausar
  document.addEventListener("keydown", (e) => {
    const etiqueta = (e.target.tagName || "").toLowerCase();
    if (["input", "select", "textarea", "button"].includes(etiqueta)) return;
    if (e.code === "Space") {
      e.preventDefault();
      estado === "reproduciendo" ? pausar() : reproducir();
    }
  });

  // Al cerrar o recargar la página, callar la voz
  window.addEventListener("beforeunload", () => sintesis.cancel());

  actualizarPantalla();
})();

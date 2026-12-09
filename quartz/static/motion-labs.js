export function mountLab(lab, signal) {
  if (lab.dataset.motionLab === "pulse") {
    mountPulse(lab, signal)
  } else if (lab.dataset.motionLab === "loops") {
    mountLoops(lab, signal)
  }
}

function mountPulse(lab, signal) {
  const units = lab.querySelector("#units")
  const travel = lab.querySelector("#travel")
  const zero = lab.querySelector("#zero")
  const format = new Intl.NumberFormat("zh-CN")
  const minCount = -(2 ** 31)
  const maxCount = 2 ** 31 - 1
  function update() {
    zero.max = travel.value
    const left = -Number(zero.value) * Number(units.value)
    const right = (Number(travel.value) - Number(zero.value)) * Number(units.value)
    const remaining = Math.min(left - minCount, maxCount - right)
    const overflow = remaining < 0
    for (const input of [units, travel, zero]) {
      lab.querySelector('output[for="' + input.id + '"]').value = format.format(Number(input.value))
    }
    const result = lab.querySelector(".motion-result")
    result.dataset.overflow = String(overflow)
    result.textContent =
      (overflow ? "超出 32 位范围。" : "全程在 32 位范围内。") +
      " 左端 " +
      format.format(left || 0) +
      " 计数，右端 " +
      format.format(right) +
      " 计数。"
    const perMm = Number(units.value)
    const marginMm = (Math.abs(remaining) / perMm).toFixed(2)
    lab.querySelector(".motion-margin").textContent =
      `从零点到正向上限可表示 ${(maxCount / perMm).toFixed(2)} mm。` +
      (overflow ? `超限最多的一端超出 ${marginMm} mm。` : `余量最小的一端还可表示 ${marginMm} mm。`)
  }
  lab.addEventListener("input", update, { signal })
  update()
}

function mountLoops(lab, signal) {
  const byId = (id) => lab.querySelector("#" + id)
  const canvas = byId("scopeCanvas")
  const ctx = canvas.getContext("2d")

  // 物理仿真状态变量
  let targetPos = 0
  let actualPos = 0
  let actualVel = 0
  let actualCur = 0
  let velIntegral = 0
  let curIntegral = 0
  let extLoad = 0 // 外部扰动阻力

  const historyLen = 300
  const histTarget = new Array(historyLen).fill(0)
  const histPos = new Array(historyLen).fill(0)
  const histVel = new Array(historyLen).fill(0)
  const histCur = new Array(historyLen).fill(0)

  function syncLabels() {
    byId("kpp-val").textContent = parseFloat(byId("kpp").value).toFixed(1)
    byId("kvp-val").textContent = byId("kvp").value
    byId("kvi-val").textContent = byId("kvi").value
    byId("imax-val").textContent = byId("imax").value + "%"
  }

  function triggerStep() {
    clearTimeout(autoStep)
    targetPos = targetPos >= 100 ? 0 : 100
    byId("status-tag").textContent = `状态：阶跃响应 → ${targetPos} mm`
    byId("status-tag").style.color = "#38bdf8"
  }

  function triggerDisturbance() {
    extLoad = 38 // 施加突发外部负载力矩
    byId("status-tag").textContent = "状态：突发外部切割阻力（观察电流环瞬时补偿）"
    byId("status-tag").style.color = "#f87171"
  }

  function resetSim() {
    clearTimeout(autoStep)
    targetPos = 0
    actualPos = 0
    actualVel = 0
    actualCur = 0
    velIntegral = 0
    curIntegral = 0
    extLoad = 0
    histTarget.fill(0)
    histPos.fill(0)
    histVel.fill(0)
    histCur.fill(0)
    byId("status-tag").textContent = "状态：已重置至零点"
    byId("status-tag").style.color = "#94a3b8"
  }

  function stepPhysics() {
    const kpp = parseFloat(byId("kpp").value)
    const kvp = parseFloat(byId("kvp").value)
    const kvi = parseFloat(byId("kvi").value)
    const imax = parseFloat(byId("imax").value)

    // 外部扰动缓慢衰减（模拟一段持续负载）
    if (extLoad > 0.05) extLoad *= 0.985
    else extLoad = 0

    // 每帧推进 8 个仿真子步。
    const dt = 0.002
    for (let s = 0; s < 8; s++) {
      // 1. 位置环
      let velRef = (targetPos - actualPos) * kpp
      velRef = Math.max(-180, Math.min(180, velRef))

      // 2. 速度环
      const velErr = velRef - actualVel
      velIntegral += velErr * dt
      velIntegral = Math.max(-80, Math.min(80, velIntegral))
      let curRef = kvp * 0.15 * velErr + kvi * 0.25 * velIntegral
      curRef = Math.max(-imax, Math.min(imax, curRef))

      // 3. 电流环 (最高频一阶惯性跟踪 + 限幅)
      const curErr = curRef - actualCur
      curIntegral += curErr * dt * 120
      actualCur += (curErr * 28 + curIntegral * 0.4) * dt
      actualCur = Math.max(-imax, Math.min(imax, actualCur))

      // 4. 电机机械动力学方程: J * dv/dt = Kt * Iq - B * v - T_load
      const accel = actualCur * 4.2 - actualVel * 1.1 - extLoad * 3.5
      actualVel += accel * dt
      actualPos += actualVel * dt
    }

    histTarget.push(targetPos)
    histTarget.shift()
    histPos.push(actualPos)
    histPos.shift()
    histVel.push(actualVel)
    histVel.shift()
    histCur.push(actualCur)
    histCur.shift()

    byId("m-pos").textContent = actualPos.toFixed(1) + " mm"
    byId("m-vel").textContent = actualVel.toFixed(1) + " mm/s"
    byId("m-cur").textContent = actualCur.toFixed(1) + " %"
  }

  function drawScope() {
    const w = canvas.width
    const h = canvas.height
    ctx.clearRect(0, 0, w, h)

    // 绘制背景网格线
    ctx.strokeStyle = "#334155"
    ctx.lineWidth = 1
    for (let y = 25; y < h; y += 42) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }

    const zeroY = h * 0.72 // 基准零线位置

    // 辅助绘图函数
    function plotLine(arr, scaleY, color, width, dash = []) {
      ctx.save()
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.setLineDash(dash)
      ctx.beginPath()
      for (let i = 0; i < arr.length; i++) {
        const x = (i / (arr.length - 1)) * w
        const y = zeroY - arr[i] * scaleY
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.restore()
    }

    plotLine(histTarget, 1.25, "#94a3b8", 1.5, [5, 5]) // 目标位置虚线
    plotLine(histCur, 0.75, "#fbbf24", 1.6) // 电流曲线
    plotLine(histVel, 0.65, "#2dd4bf", 1.8) // 速度曲线
    plotLine(histPos, 1.25, "#38bdf8", 2.6) // 实际位置主曲线
  }

  function loop() {
    if (signal.aborted || !lab.isConnected) return
    stepPhysics()
    drawScope()
    requestAnimationFrame(loop)
  }

  // 页面加载 0.4 秒后自动触发一次阶跃演示
  const autoStep = setTimeout(triggerStep, 400)
  signal.addEventListener("abort", () => clearTimeout(autoStep), { once: true })
  lab.addEventListener("input", syncLabels, { signal })
  byId("step").addEventListener("click", triggerStep, { signal })
  byId("load").addEventListener("click", triggerDisturbance, { signal })
  byId("reset").addEventListener("click", resetSim, { signal })
  syncLabels()
  loop()
}

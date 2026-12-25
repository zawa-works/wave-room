'use strict';

window.createWaveStage = function createWaveStage(view, onCount) {
  const {
    DirectionalLight, GLTFLoader, Group, HemisphereLight, PerspectiveCamera, Quaternion,
    Scene, Vector3, VRMLoaderPlugin, VRMUtils, WebGLRenderer
  } = Street3D;
  const cast = [
    { file: 'ShortHair', angle: -38, radius: .82, height: -.045, lead: 'right' },
    { file: 'SoftHair', angle: -13, radius: 1.11, height: .055, lead: 'left' },
    { file: 'College', angle: 13, radius: 1.14, height: .046, lead: 'right' },
    { file: 'Onesan', angle: 38, radius: .84, height: -.052, lead: 'left' }
  ];
  const radians = Math.PI / 180;
  const interval = 1000 / 30;
  const cameraInterval = 1000 / 15;
  const idleInterval = 1000 / 12;
  const eyeLevel = 1.52;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const scene = new Scene();
  const camera = new PerspectiveCamera(55, 1, .05, 15);
  const renderer = new WebGLRenderer({ alpha: true, antialias: true });
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  const lineup = [];
  const parentRotation = new Quaternion();
  const rotation = new Quaternion();
  const target = new Vector3();
  const direction = new Vector3();
  const key = new DirectionalLight(0xfff1ec, 1.65);
  const rim = new DirectionalLight(0xfcd2ff, .85);

  let request = 0;
  let lastFrame = -Infinity;
  let cheering = false;
  let reaction = 0;
  let resize = true;
  let yaw = 0;
  let desiredYaw = 0;
  let pointer;
  let visible = true;
  let cameraActive = false;

  renderer.domElement.setAttribute('aria-hidden', 'true');
  view.append(renderer.domElement);
  camera.position.set(0, eyeLevel, 0);
  key.position.set(-.5, 2.8, 1.4);
  rim.position.set(1.5, 2.5, -3);
  scene.add(new HemisphereLight(0xffeef7, 0xd6bbdf, 1.55), key, rim);

  function requestDraw() {
    if (!request && visible && !document.hidden) request = requestAnimationFrame(draw);
  }

  function portraitLift() {
    return camera.aspect < .8 ? .18 : 0;
  }

  function placeAvatar(person, portrait) {
    const { angle, radius, group, index, headY, height } = person;
    const distance = radius * (portrait ? (index === 0 || index === 3 ? 1.55 : 1.35) : 1);
    group.position.set(Math.sin(angle) * distance, eyeLevel - headY + height + portraitLift(), -Math.cos(angle) * distance);
  }

  function resizeView() {
    const width = view.clientWidth;
    const height = view.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    const close = camera.aspect < 1.36;
    const portrait = camera.aspect < .8;
    const horizontalFov = (portrait ? 94 : close ? 109 : 99) * radians;
    camera.fov = 2 * Math.atan(Math.tan(horizontalFov / 2) / camera.aspect) / radians;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, close ? 1.4 : 1.6));
    renderer.setSize(width, height, false);
    lineup.forEach((person) => {
      placeAvatar(person, portrait);
      person.group.updateMatrixWorld(true);
      person.model.springBoneManager?.reset();
    });
    resize = false;
  }

  function aim(bone, bindDirection, facing, x, y, z) {
    bone.parent.getWorldQuaternion(parentRotation);
    target.set(x, y, z).applyQuaternion(facing).applyQuaternion(parentRotation.invert()).normalize();
    direction.copy(bindDirection);
    rotation.setFromUnitVectors(direction, target);
    bone.quaternion.copy(rotation);
  }

  function pose(person, time, delta) {
    const { model, group, bones, arm, index, lead } = person;
    const phase = time * .002 + index * 1.43;
    const motion = reduced.matches ? 0 : 1;
    const pulse = Math.sin(time * .012 + index * 1.28);
    const gaze = -yaw - group.rotation.y;
    bones.head.rotation.set(
      .025 * Math.sin(phase) * motion - .09 * reaction,
      Math.max(-.13, Math.min(.13, gaze * .14)),
      (.034 + reaction * .08) * Math.sin(phase) * motion
    );
    if (bones.chest) bones.chest.rotation.x = .015 * Math.sin(phase) * motion + .10 * reaction;
    if (bones.spine) bones.spine.rotation.z = (.015 * Math.sin(phase) + reaction * .03 * pulse) * motion;
    group.position.y = eyeLevel - person.headY + person.height +
      portraitLift() + motion * (.005 * Math.sin(phase) + .042 * reaction * Math.abs(pulse));
    for (const hand of arm) {
      const lift = reaction * (hand.side === lead ? 1 : .76);
      aim(hand.upper, hand.upperDirection, group.quaternion,
        hand.sideSign * (.27 + .62 * lift), -.96 + .52 * lift, .09 + .24 * lift);
      aim(hand.lower, hand.lowerDirection, group.quaternion,
        hand.sideSign * (-.16 + .15 * lift + .39 * lift * pulse * motion),
        -.69 + 1.61 * lift, .40 + .04 * Math.sin(phase + hand.sideSign) * motion);
      if (hand.wrist) hand.wrist.rotation.z = hand.sideSign * (.11 + .28 * pulse * lift * motion);
    }
    const expressions = model.expressionManager;
    const blinkTime = (time * .001 + index * .97) % 4.7;
    const blink = Math.max(0, 1 - Math.abs(blinkTime - 2.98) / .135);
    expressions?.setValue('happy', .14 + .64 * reaction);
    expressions?.setValue('aa', reaction * (.46 + .29 * Math.sin(time * .014 + index) * motion));
    expressions?.setValue('blink', blink);
    model.update(delta);
  }

  function draw(time) {
    request = 0;
    if (!visible || document.hidden) return;
    const animated = !reduced.matches && (cheering || reaction > 0);
    const turning = Math.abs(yaw - desiredYaw) > .001;
    const movingInterval = cameraActive ? cameraInterval : interval;
    const frameInterval = animated || turning || resize ? movingInterval : idleInterval;
    if (time - lastFrame < frameInterval) {
      requestDraw();
      return;
    }
    const delta = Math.min(.05, (time - lastFrame) / 1000);
    lastFrame = time;
    if (reduced.matches) reaction = Number(cheering);
    else reaction = Math.max(0, Math.min(1, reaction + delta * (cheering ? 6 : -4)));
    if (resize) resizeView();
    yaw += (desiredYaw - yaw) * (reduced.matches ? 1 : .28);
    camera.rotation.y = yaw;
    lineup.forEach((person) => pose(person, time, delta));
    renderer.render(scene, camera);
    if (lineup.length && ((!reduced.matches && !cameraActive) || animated || turning)) {
      requestDraw();
    }
  }

  function turn(value) {
    desiredYaw = Math.max(-.85, Math.min(.85, value));
    requestDraw();
  }

  view.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    pointer = { id: event.pointerId, x: event.clientX, yaw: desiredYaw };
    view.setPointerCapture(event.pointerId);
  });
  view.addEventListener('pointermove', (event) => {
    if (pointer?.id === event.pointerId) turn(pointer.yaw + (event.clientX - pointer.x) * .005);
  });
  view.addEventListener('lostpointercapture', () => { pointer = undefined; });
  view.addEventListener('dblclick', () => turn(0));
  view.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') turn(desiredYaw + .14);
    else if (event.key === 'ArrowRight') turn(desiredYaw - .14);
    else if (event.key === 'Home') turn(0);
    else return;
    event.preventDefault();
  });

  new ResizeObserver(() => {
    resize = true;
    requestDraw();
  }).observe(view);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) requestDraw();
  }).observe(view);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelAnimationFrame(request);
      request = 0;
    } else requestDraw();
  });
  reduced.addEventListener('change', requestDraw);

  async function load(config, index) {
    const { userData: { vrm: model } } = await loader.loadAsync('Models/' + config.file + '.vrm');
    if (!model?.humanoid) throw new Error(config.file + ': VRM humanoid is missing');
    VRMUtils.rotateVRM0(model);
    model.scene.updateMatrixWorld(true);
    model.scene.traverse((node) => { if (node.isSkinnedMesh) node.frustumCulled = false; });
    const bone = (name) => model.humanoid.getNormalizedBoneNode(name);
    const bones = { head: bone('head'), chest: bone('chest'), spine: bone('spine') };
    const arm = ['left', 'right'].map((side) => {
      const upper = bone(side + 'UpperArm');
      const lower = bone(side + 'LowerArm');
      const wrist = bone(side + 'Hand');
      // Measure the outward direction after VRM0 has been turned to face the camera.
      const outward = lower.getWorldPosition(new Vector3()).sub(upper.getWorldPosition(new Vector3()));
      return {
        side, upper, lower, wrist, sideSign: Math.sign(outward.x),
        upperDirection: lower.position.clone().normalize(),
        lowerDirection: wrist.position.clone().normalize()
      };
    });
    const headY = bones.head.getWorldPosition(new Vector3()).y;
    const angle = config.angle * radians;
    const group = new Group();
    group.add(model.scene);
    group.rotation.y = -angle;
    const person = { ...config, index, angle, group, model, bones, arm, headY };
    placeAvatar(person, camera.aspect < .8);
    scene.add(group);
    group.updateMatrixWorld(true);
    model.springBoneManager?.reset();
    lineup.push(person);
    onCount(lineup.length);
    requestDraw();
  }

  return {
    ready: Promise.allSettled(cast.map(load)),
    setCameraActive(active) {
      if (cameraActive === active) return;
      cameraActive = active;
      if (!active) requestDraw();
    },
    setCheering(active) {
      cheering = active;
      requestDraw();
    }
  };
};

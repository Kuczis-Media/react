import React, { useLayoutEffect, useRef } from 'react';
import { register, render } from '../shared/runtime.jsx';

// Optional compatibility renderer. The public page applies publications directly
// to its visible HTML; callers that already use React can still reconcile it.
const templates = new WeakMap();
const navigationLabels = new WeakMap();
const bindings = {
  home: { title: '.text-2', subtitle: '.text-1', body: '.text-3', cta: '#login-cta' },
  about: { title: '.title', subtitle: '.column.right .text', body: '.column.right p', cta: '.column.right a' },
  services: { title: '.title', subtitle: '.landing-section-subtitle', body: '.landing-section-body', cta: '.landing-section-cta' },
  pricing: { title: '.title', subtitle: '.landing-section-subtitle', body: '.pricing-intro', cta: '.landing-section-cta' },
  skills: { title: '.title', subtitle: '.column.left .text', body: '.column.left p', cta: '.column.left a' },
  contact: { title: '.title', subtitle: '.column.left .text', body: '.column.left > p', cta: '.landing-section-cta' }
};
const attrNames = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', fetchpriority: 'fetchPriority', 'stroke-width': 'strokeWidth', 'stroke-linecap': 'strokeLinecap', 'stroke-linejoin': 'strokeLinejoin', 'fill-rule': 'fillRule', 'clip-rule': 'clipRule' };
const camel = (name) => name.startsWith('--') ? name : name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const color = (value) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : undefined;
function imageUrl(value) {
  if (typeof value !== 'string' || /[\u0000-\u0020\u007f\\]/.test(value.trim())) return '';
  const text = window.ChemLandingSections?.safeUrl(value, 'image') ?? value.trim();
  if (/^\/(?!\/)/.test(text)) return text;
  try { const url = new URL(text); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
function safeHref(value, enabled) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (/^#[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(text)) return enabled.has(text.slice(1)) ? text : '';
  if (!text || text.startsWith('//') || /[\u0000-\u0020\u007f\\]/.test(text)) return '';
  if (/^\/(?!\/)/.test(text)) return text;
  try { const url = new URL(text); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}
function capture(container) {
  return [...container.querySelectorAll(':scope > section')].filter(section => Object.hasOwn(bindings, section.id)).map((section) => {
    const targets = new Map(Object.entries(bindings[section.id] || {}).map(([key, selector]) => [section.querySelector(selector), key]));
    function visit(node) {
      if (node.nodeType === 3) return node.textContent;
      if (node.nodeType !== 1) return null;
      // These established widgets own their canvas/CAPTCHA/checkout DOM. Keep
      // the actual nodes, input values, listeners and 3D instance when reordering.
      if (node.matches('#hero-biomolecule, form[name="contact"], [data-pricing], .hero-typewriter, .hero-scene, .contact-list')) return { widget: node };
      const attrs = {};
      for (const attr of node.attributes) {
        if (/^on/i.test(attr.name) || attr.name === 'style') continue;
        attrs[attrNames[attr.name] || attr.name] = ['hidden', 'required'].includes(attr.name) ? true : attr.value;
      }
      if (node.hasAttribute('style')) attrs.style = Object.fromEntries(Array.from(node.style).map((key) => [camel(key), node.style.getPropertyValue(key)]));
      const systemItems = (section.id === 'services' && node.matches('.serv-content')) || (section.id === 'skills' && node.matches('.steps-list'));
      return { tag: node.localName, attrs, systemItems: systemItems ? section.id : null, binding: targets.get(node), image: section.id === 'about' && node.matches('.column.left img'), children: [...node.childNodes].map(visit).filter((value) => value !== null) };
    }
    return { id: section.id, node: visit(section) };
  });
}
function NativeWidget({ node }) {
  const ref = useRef(null);
  useLayoutEffect(() => { ref.current.append(node); return () => { node.remove(); }; }, [node]);
  return <div ref={ref} style={{ display: 'contents' }} />;
}
function ManagedLink({ tag, attrs, text }) {
  const ref = useRef(null);
  // The session hint replaces this label after each publication. Do not let
  // it detach a Text node owned by React and leave a stale login label behind.
  useLayoutEffect(() => {
    ref.current.textContent = text;
    if (attrs.href) ref.current.setAttribute('href', attrs.href);
    else ref.current.removeAttribute('href');
  });
  return React.createElement(tag, { ...attrs, ref });
}
function Template({ node, config, enabled, root = false }) {
  if (typeof node === 'string') return node;
  if (node.widget) return <NativeWidget node={node.widget} />;
  if (config && node.systemItems && Object.hasOwn(config, 'items')) return <SystemItems node={node} config={config} enabled={enabled} />;
  const attrs = { ...node.attrs };
  let children = node.children;
  if (config && node.binding) {
    if (node.binding === 'cta') {
      const href = safeHref(config.ctaHref, enabled);
      attrs.href = href || undefined; attrs.hidden = !href || !config.ctaLabel?.trim(); attrs['data-landing-managed'] = 'true';
      return <ManagedLink tag={node.tag} attrs={attrs} text={config.ctaLabel || ''} />;
    } else if (typeof config[node.binding] === 'string') children = [config[node.binding]];
  }
  if (config && node.image) {
    attrs.src = imageUrl(config.imageUrl) || undefined; attrs.hidden = !attrs.src; attrs.alt = config.imageAlt || '';
    attrs.loading = 'lazy'; attrs.decoding = 'async';
  }
  if (root && config) {
    attrs.hidden = config.enabled === false;
    attrs['data-landing-managed'] = 'true';
    attrs.style = { ...attrs.style, backgroundColor: color(config.backgroundColor), color: color(config.textColor), '--landing-background': color(config.backgroundColor), '--landing-text': color(config.textColor), '--landing-accent': color(config.accentColor) };
    if (['services', 'skills'].includes(config.id)) {
      attrs.className = (attrs.className || '').split(/\s+/).filter(name => name && name !== 'landing-no-items').join(' ');
      if (Array.isArray(config.items) && !config.items.length) attrs.className += ' landing-no-items';
    }
    if (config.id === 'home') {
      const visual = config.heroVisual === 'image' ? 'image' : config.heroVisual === 'biomolecule-banner' ? 'biomolecule-banner' : 'biomolecule';
      const image = visual === 'image' ? imageUrl(config.imageUrl) : '';
      attrs.className = ['home', visual !== 'image' && 'has-biomolecule', visual === 'biomolecule-banner' && 'has-biomolecule-banner', image && 'has-hero-image'].filter(Boolean).join(' ');
      attrs['data-hero-visual'] = visual;
      attrs.style.backgroundImage = image ? `linear-gradient(100deg, rgba(5,15,30,.72), rgba(5,15,30,.3)), url("${image.replace(/["\\]/g, '')}")` : undefined;
    }
    if (config.id === 'about') attrs.className = `about${imageUrl(config.imageUrl) ? '' : ' landing-no-image'}`;
    if (config.id === 'contact') for (const [key, variable] of Object.entries({ formBackgroundColor: '--contact-form-background', fieldBackgroundColor: '--contact-field-background', fieldTextColor: '--contact-field-text', fieldBorderColor: '--contact-field-border', fieldFocusColor: '--contact-field-focus', labelTextColor: '--contact-label-text' })) attrs.style[variable] = color(config[key]);
  }
  const rendered = children.map((child, i) => <Template key={i} node={child} config={config} enabled={enabled} />);
  if (config && !['home', 'about'].includes(config.id) && node.attrs?.className === 'max-width') rendered.push(<img key="managed-image" className="landing-section-image" src={imageUrl(config.imageUrl) || undefined} alt={config.imageAlt || ''} hidden={!imageUrl(config.imageUrl)} width="1200" height="675" loading="lazy" decoding="async" />);
  return React.createElement(node.tag, attrs, ['img', 'input', 'br', 'hr', 'wbr', 'source'].includes(node.tag) ? undefined : rendered);
}
function CustomImage({ config, className }) {
  const src = imageUrl(config.imageUrl);
  return <img className={className} src={src || undefined} alt={config.imageAlt || ''} hidden={!src} width="1200" height="675" loading="lazy" decoding="async" fetchPriority="low" />;
}
function CustomLink({ config, enabled, className = 'landing-section-cta' }) {
  const href = safeHref(config.ctaHref, enabled);
  return <a className={className} href={href || undefined} hidden={!href || !config.ctaLabel?.trim()}>{config.ctaLabel || ''}</a>;
}
function findTemplate(node, className) {
  if (!node || typeof node === 'string') return null;
  if (node.attrs?.className?.split(/\s+/).includes(className)) return node;
  for (const child of node.children || []) { const match = findTemplate(child, className); if (match) return match; }
  return null;
}
function SystemItems({ node, config, enabled }) {
  const api = window.ChemLandingSections;
  const items = api?.normalizeSystemItems(config.id, config.items) || [];
  const defaults = api?.defaultSystemItems(config.id) || [];
  const sources = node.children.filter(child => child && typeof child === 'object' && ['article', 'li'].includes(child.tag));
  const keyed = sources.some(source => source.attrs?.['data-landing-item']);
  const sourceFor = item => keyed ? sources.find(source => source.attrs?.['data-landing-item'] === item.id) : sources[defaults.findIndex(source => source.id === item.id)];
  const rendered = items.map((item, index) => {
    const source = sourceFor(item);
    const image = <CustomImage config={item} className="landing-item-image" />;
    const cta = <CustomLink config={item} enabled={enabled} className="landing-item-cta" />;
    if (config.id === 'skills') return <li key={item.id} data-reveal="" data-landing-item={item.id}><span className="step-number">{index + 1}</span><div><strong hidden={!item.title}>{item.title}</strong>{image}<p hidden={!item.body}>{item.body}</p>{cta}</div></li>;
    const box = findTemplate(source, 'box');
    const icon = findTemplate(source, 'card-icon')?.children.filter(child => typeof child === 'string').join('') || '▤';
    const decorations = (box?.children || []).filter(child => child && typeof child === 'object' && child.attrs?.className?.split(/\s+/).some(name => name.startsWith('mini-')));
    return <article key={item.id} className="card" data-reveal="" data-landing-item={item.id}><div className="box"><span className="card-index">{String(index + 1).padStart(2, '0')}</span><span className="card-icon">{icon}</span><div className="text" hidden={!item.title}>{item.title}</div>{image}<p hidden={!item.body}>{item.body}</p>{decorations.map((decoration, i) => <Template key={i} node={decoration} config={null} enabled={enabled} />)}{cta}</div></article>;
  });
  return React.createElement(node.tag, { ...node.attrs, hidden: !items.length }, rendered);
}
function CustomSection({ config, enabled }) {
  const items = ['cards', 'faq'].includes(config.type) ? config.items || [] : [];
  const itemContent = item => <div className="landing-custom-item-content">
    <CustomImage config={item} className="landing-custom-item-image" />
    <p className="landing-custom-item-body" hidden={!item.body}>{item.body || ''}</p>
    <CustomLink config={item} enabled={enabled} />
  </div>;
  return <section id={config.id} className={`landing-custom landing-custom-${config.type}`} data-layout={config.layout === 'split' ? 'split' : 'centered'} data-has-image={Boolean(imageUrl(config.imageUrl)).toString()} data-landing-managed="true" hidden={config.enabled === false}
    style={{ backgroundColor: color(config.backgroundColor), color: color(config.textColor), '--landing-background': color(config.backgroundColor), '--landing-text': color(config.textColor), '--landing-accent': color(config.accentColor) }}>
    <div className="max-width">
      <div className="landing-custom-layout">
        <div className="landing-custom-intro">
          <p className="landing-custom-subtitle" hidden={!config.subtitle}>{config.subtitle || ''}</p>
          <h2 className="title" hidden={!config.title}>{config.title || ''}</h2>
          <p className="landing-custom-body" hidden={!config.body}>{config.body || ''}</p>
          <CustomLink config={config} enabled={enabled} />
        </div>
        <CustomImage config={config} className="landing-custom-image" />
      </div>
      <div className="landing-custom-items" hidden={!items.length}>
        {items.map(item => config.type === 'faq'
          ? <details key={item.id} className="landing-custom-faq-item" data-landing-item={item.id}><summary className="landing-custom-item-title">{item.title || 'Pytanie'}</summary>{itemContent(item)}</details>
          : <article key={item.id} className="landing-custom-card" data-landing-item={item.id}><h3 className="landing-custom-item-title" hidden={!item.title}>{item.title || ''}</h3>{itemContent(item)}</article>)}
      </div>
    </div>
  </section>;
}
function synchronizeNavigation(sections) {
  const menu = document.querySelector('.navbar .menu');
  if (!menu) return;
  const ids = new Set(sections.map(section => section.id));
  menu.querySelectorAll('[data-landing-navigation]').forEach(item => { if (!ids.has(item.dataset.landingNavigation)) item.remove(); });
  const links = [];
  for (const section of sections) {
    const custom = !Object.hasOwn(bindings, section.id);
    const visible = section.enabled !== false && (custom ? section.showInNav === true : section.showInNav !== false);
    const matches = [...menu.querySelectorAll(`a[href="#${section.id}"]`)];
    let link = matches[0];
    matches.slice(1).forEach(node => node.closest('li')?.remove());
    if (!link && visible) {
      const item = document.createElement('li');
      item.dataset.landingNavigation = section.id;
      link = document.createElement('a'); link.setAttribute('href', `#${section.id}`);
      item.append(link); menu.append(item);
    }
    if (!link) continue;
    if (!custom && !navigationLabels.has(link)) navigationLabels.set(link, link.textContent);
    const item = link.closest('li');
    if (!item) continue;
    if (custom) item.dataset.landingNavigation = section.id;
    item.hidden = !visible;
    link.textContent = section.navLabel?.trim() || (custom ? section.title?.trim() || 'Sekcja' : navigationLabels.get(link) || section.title || 'Sekcja');
    links.push(item);
  }
  const fixed = [...menu.children].find(item => !links.includes(item)) || null;
  links.forEach(item => menu.insertBefore(item, fixed));
}
register('landing-page', ({ template, model }) => {
  const sections = model ? [...model.sections].sort((a, b) => a.order - b.order) : template;
  const enabled = new Set(sections.filter((section) => section.enabled !== false).map((section) => section.id));
  useLayoutEffect(() => { if (model) synchronizeNavigation(sections); });
  return <>{sections.map((section) => {
    const source = template.find((item) => item.id === section.id);
    if (source) return <Template key={section.id} node={source.node} config={model ? section : null} enabled={enabled} root />;
    const config = window.ChemLandingSections?.isCustomSectionId(section.id) ? window.ChemLandingSections.normalizeCustomSection(section) : null;
    return config ? <CustomSection key={`${section.id}:${config.type}`} config={config} enabled={enabled} /> : null;
  })}</>;
});
export function renderLanding(container, model = null) {
  if (!container || new URL(location.href).searchParams.get('uiRenderer') === 'legacy') return false;
  if (!templates.has(container)) templates.set(container, capture(container));
  return render('landing-page', container, { template: templates.get(container), model });
}

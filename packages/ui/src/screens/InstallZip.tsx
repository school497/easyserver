import React, { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { FileArchive } from 'lucide-react-native';
import { PackageError, iconDataUrl, isOnline, readPluginZip, type Platform, type PluginPackage } from '@easyserver/core';
import type { LocalFile } from '../backend/types';
import { Sheet, SheetButtons } from '../components/Modal';
import { Target } from '../components/Page';
import { PluginIcon } from '../components/PluginIcon';
import { Button, Mono, Spinner, T } from '../components/primitives';
import { formatBytes, pickFiles, platformName } from '../platform';
import { backend, navigate, selectedServer, store, toast, useApp } from '../state';

/** Opens the file picker, then the review sheet (rendered by App so it covers the whole window). */
export function InstallZipButton() {
  const server = useApp(selectedServer);
  const online = backend().mode === 'server' || isOnline(server);
  const pick = async () => {
    const [zip] = await pickFiles({ accept: ['.zip'], single: true });
    if (zip) store.set({ zip });
  };
  return (
    <Target id="plugins.zip" radius={8}>
      <Button icon={FileArchive} title="Install from Zip…" onPress={pick} disabled={!server || !online} />
    </Target>
  );
}

type Read = { pkg: PluginPackage; problems: null } | { pkg: null; problems: string[] };

function read(file: LocalFile): Read {
  try {
    return { pkg: readPluginZip(file.data), problems: null };
  } catch (e: any) {
    return { pkg: null, problems: e instanceof PackageError ? e.problems : [e?.message ?? String(e)] };
  }
}

/** Shows what a zip contains (or everything wrong with it) before it goes to the server. */
export function InstallZipSheet({ file }: { file: LocalFile }) {
  const { pkg, problems } = useMemo(() => read(file), [file]);
  const server = useApp(selectedServer);
  const installed = useApp((s) => (pkg ? s.plugins.find((p) => p.plugin_id === pkg.manifest.id) : undefined));
  // An AI sometimes gives the new version another id, which would quietly install a second copy.
  const twin = useApp((s) => (pkg && !installed ? s.plugins.find((p) => !p.source_url && p.name.trim().toLowerCase() === pkg.manifest.name.trim().toLowerCase()) : undefined));
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => store.set({ zip: null });
  const serverName = server?.name ?? 'the server';

  if (!pkg) {
    const text = problems.map((p) => `• ${p}`).join('\n');
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(`EasyServer can't install ${file.path}. Fix these problems:\n${text}`);
        toast('Problems copied.');
      } catch {
        toast("Couldn't copy. Select the text instead.", 'error');
      }
    };
    return (
      <Sheet
        title={`“${file.path}” Can't Be Installed`}
        message={`Fix ${problems.length === 1 ? 'this problem' : `these ${problems.length} problems`} and zip it again. If an AI made it, copy the list and paste it back to the AI.`}
        onClose={close}
        width={560}
      >
        <ScrollView style={{ maxHeight: 280, marginBottom: 14 }}>
          <Mono lines={text.split('\n')} />
        </ScrollView>
        <SheetButtons>
          <Button title="Copy Problems" onPress={copy} />
          <Button kind="primary" title="Done" onPress={close} />
        </SheetButtons>
      </Sheet>
    );
  }

  const m = pkg.manifest;
  const wrongOs = !!server?.platform && !m.platforms.includes(server.platform as Platform);
  const install = async () => {
    setError(null);
    setStep('Preparing…');
    try {
      const id = await backend().installZip(file, setStep);
      close();
      toast(installed ? `${m.name} is now version ${m.version}.` : `${m.name} is installed.`);
      navigate('plugins', { kind: 'plugin', pluginId: id });
    } catch (e: any) {
      setError(e?.message ?? String(e));
      setStep(null);
    }
  };

  return (
    <Sheet title={installed ? 'Update Plugin' : 'Install Plugin'} onClose={close} width={480} dismissable={!step}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 }}>
        <PluginIcon id={m.id} name={m.name} uri={iconDataUrl(m.icon, pkg.files[m.icon])} size={64} />
        <View style={{ flex: 1 }}>
          <T v="headline">{m.name}</T>
          <T color="secondary">
            {m.developer} · Version {m.version}
          </T>
          <T v="callout" color="secondary" numberOfLines={2}>
            {m.subtitle ?? formatBytes(file.data.length)}
          </T>
        </View>
      </View>
      {installed ? (
        <T style={{ marginBottom: 10 }}>
          Replaces version {installed.version}
          {installed.source_url ? ' from the plugin store' : ''} on {serverName}. Its settings, configuration and data are kept.
        </T>
      ) : null}
      {twin ? (
        <T style={{ marginBottom: 10 }}>
          {m.name} is already installed with a different ID, so this adds a second copy. To update it instead, set “id” in easyserver.plugin.json to {twin.plugin_id} and zip it again.
        </T>
      ) : null}
      {wrongOs ? (
        <T color="redText" style={{ marginBottom: 10 }}>
          {m.name} works on {m.platforms.map(platformName).join(' and ')}, but {serverName} runs {platformName(server!.platform)}.
        </T>
      ) : (
        <T color="secondary" style={{ marginBottom: 12 }}>
          This plugin isn't from the plugin store. It can run programs and read files on {serverName}, so only install it if you trust who made it.
        </T>
      )}
      {pkg.warnings.length ? (
        <View style={{ marginBottom: 12 }}>
          <T v="callout" color="secondary" style={{ marginBottom: 6 }}>
            Works, but worth checking:
          </T>
          <ScrollView style={{ maxHeight: 130 }}>
            <Mono lines={pkg.warnings.map((w) => `• ${w}`)} />
          </ScrollView>
        </View>
      ) : null}
      {error ? (
        <ScrollView style={{ maxHeight: 130, marginBottom: 12 }}>
          <T color="redText" selectable>
            {error}
          </T>
        </ScrollView>
      ) : null}
      {step ? (
        <View style={{ marginBottom: 8 }}>
          <Spinner label={step} />
        </View>
      ) : null}
      <SheetButtons>
        <Button title="Cancel" onPress={close} disabled={!!step} />
        <Button kind="primary" title={installed ? 'Update' : 'Install'} onPress={install} loading={!!step} disabled={wrongOs} />
      </SheetButtons>
    </Sheet>
  );
}

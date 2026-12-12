import { describe, expect, it } from 'vitest';
// @ts-ignore
import { pickAudioStreamIndex, selectAudioTrack, selectFileFromStats } from './torrentStreamer.js';
// @ts-ignore
import { findExternalAudioFilesForEpisode } from './torboxClient.js';

describe('pickAudioStreamIndex', () => {
  it('never picks German or other non-Russian dubs when requestedLang is ru', () => {
    const multiAudioTracks = [
      { audioIndex: 0, lang: 'jpn', title: 'Japanese (Original)' },
      { audioIndex: 1, lang: 'eng', title: 'English (Dub)' },
      { audioIndex: 2, lang: 'deu', title: 'German Dub' },
      { audioIndex: 3, lang: 'fra', title: 'French Dub' },
      { audioIndex: 4, lang: 'spa', title: 'Spanish' },
    ];

    expect(pickAudioStreamIndex(multiAudioTracks, 'ru', '')).toBe(0);
    expect(pickAudioStreamIndex(multiAudioTracks, 'ru', 'Стандартная озвучка')).toBe(0);
  });

  it('picks Russian track even if German Dub appears earlier in the container', () => {
    const tracks = [
      { audioIndex: 0, lang: 'jpn', title: 'Japanese' },
      { audioIndex: 1, lang: 'ger', title: 'German Dub' },
      { audioIndex: 2, lang: 'rus', title: 'AniLibria' },
    ];

    expect(pickAudioStreamIndex(tracks, 'ru', '')).toBe(2);
  });

  it('still picks untagged dub track alongside Japanese/English', () => {
    const tracks = [
      { audioIndex: 0, lang: 'und', title: 'Dub' },
      { audioIndex: 1, lang: 'jpn', title: 'Japanese' },
    ];

    expect(pickAudioStreamIndex(tracks, 'ru', '')).toBe(0);
  });

  it('picks German track when requestedLang is de and ignores earlier English dub on generic voice', () => {
    const multiAudioTracks = [
      { audioIndex: 0, lang: 'jpn', title: 'Japanese (Original)' },
      { audioIndex: 1, lang: 'eng', title: 'English (Dub)' },
      { audioIndex: 2, lang: 'deu', title: 'German Dub' },
      { audioIndex: 3, lang: 'fra', title: 'French Dub' },
    ];

    expect(pickAudioStreamIndex(multiAudioTracks, 'de', '')).toBe(2);
    expect(pickAudioStreamIndex(multiAudioTracks, 'de', 'Дубляж')).toBe(2);
    expect(pickAudioStreamIndex(multiAudioTracks, 'de', 'Немецкий дубляж')).toBe(2);

    const untaggedGerman = [
      { audioIndex: 0, lang: 'eng', title: 'English (Dub)' },
      { audioIndex: 1, lang: 'und', title: 'Deutsch 5.1' },
    ];
    expect(pickAudioStreamIndex(untaggedGerman, 'de', 'Дубляж')).toBe(1);
  });
});

describe('selectFileFromStats', () => {
  it('handles AniLibria filenames with TV-01 / Season 01 and NCOP01 without picking episode 2', () => {
    const stats = [
      { id: 0, path: 'Mushoku Tensei/NCOP01.mkv', length: 50_000_000, zeroBasedId: true },
      { id: 1, path: 'Mushoku Tensei/Mushoku_Tensei_TV-01_[02]_[AniLibria_TV].mkv', length: 300_000_000, zeroBasedId: true },
      { id: 2, path: 'Mushoku Tensei/Mushoku_Tensei_TV-01_[01]_[AniLibria_TV].mkv', length: 300_000_000, zeroBasedId: true },
    ];

    const picked = selectFileFromStats(stats, undefined, 1, 1);
    expect(picked.path).toContain('[01]');
  });

  it('ignores off-by-one fileIdx when filename clearly shows a different episode', () => {
    const stats = [
      { id: 0, path: 'Mushoku Tensei - 00 [Prologue].mkv', length: 200_000_000, zeroBasedId: true },
      { id: 1, path: 'Mushoku Tensei - 01.mkv', length: 300_000_000, zeroBasedId: true },
      { id: 2, path: 'Mushoku Tensei - 02.mkv', length: 300_000_000, zeroBasedId: true },
    ];

    const picked = selectFileFromStats(stats, 2, 1, 1);
    expect(picked.path).toBe('Mushoku Tensei - 01.mkv');
  });

  it('does not pick Season 3 or Season 5 episode 1 when requesting Season 1 episode 1', () => {
    const mushokuPack = [
      { id: 0, path: 'Mushoku Tensei/3 сезон/01.mkv', length: 400_000_000, zeroBasedId: true },
      { id: 1, path: 'Mushoku Tensei/2 сезон/01.mkv', length: 400_000_000, zeroBasedId: true },
      { id: 2, path: 'Mushoku Tensei/01.mkv', length: 400_000_000, zeroBasedId: true },
    ];

    expect(selectFileFromStats(mushokuPack, undefined, 1, 1).path).toBe('Mushoku Tensei/01.mkv');
    expect(selectFileFromStats(mushokuPack, 0, 1, 1).path).toBe('Mushoku Tensei/01.mkv');

    const jojoPack = [
      { id: 0, path: 'JoJo/Season 5 - Golden Wind/01.mkv', length: 400_000_000, zeroBasedId: true },
      { id: 1, path: 'JoJo/Season 3/01.mkv', length: 400_000_000, zeroBasedId: true },
      { id: 2, path: 'JoJo/Phantom Blood/01.mkv', length: 400_000_000, zeroBasedId: true },
    ];

    expect(selectFileFromStats(jojoPack, undefined, 1, 1).path).toBe('JoJo/Phantom Blood/01.mkv');
    expect(selectFileFromStats(jojoPack, 0, 1, 1).path).toBe('JoJo/Phantom Blood/01.mkv');
  });
});

describe('selectFileFromStats episode safety', () => {
  const file = (id: number, p: string, length = 1000) => ({ id, index: id, path: p, length, zeroBasedId: true });

  it('matches SxxExx on the file name, not on a pack folder name', () => {
    const stats = [
      file(0, 'Show.S01E01-12.1080p/Show.S01E01.mkv', 900),
      file(1, 'Show.S01E01-12.1080p/Show.S01E05.mkv', 1000),
    ];
    expect(selectFileFromStats(stats, undefined, 1, 5).id).toBe(1);
  });

  it('returns null instead of the largest file when the episode is missing', () => {
    const stats = [file(0, 'Show - 01.mkv', 500), file(1, 'Show - 02.mkv', 900)];
    expect(selectFileFromStats(stats, undefined, 1, 7)).toBeNull();
  });

  it('prefers the Torrentio file name over a fileIdx that TorBox numbers differently', () => {
    // Real case: Torrentio fileIdx 26 = "... 27", but TorBox id 26 is "... 08"
    const stats = [file(26, 'Show - 08.mkv'), file(3, 'Show - 27.mkv')];
    expect(selectFileFromStats(stats, 26, 2, 3, { fileName: 'Show - 27.mkv' }).id).toBe(3);
  });

  it('prefers the TV episode over a larger Director\'s Cut file in the same pack', () => {
    const stats = [
      file(0, "[Beatrice-Raws] Re Zero 01 [BDRip 1920x1080 x264 FLAC].mkv", 1000),
      file(12, "[Beatrice-Raws] Re Zero kara Hajimeru Isekai Seikatsu - Director's Cut - 01 [BDRip 1080p x265 FLAC].mkv", 3000),
    ];
    expect(selectFileFromStats(stats, undefined, 1, 1).id).toBe(0);
  });

  it('does not treat every episode as an extra because of the folder name', () => {
    const stats = [file(0, 'Show TV + OVA/Show - 01.mkv', 900), file(1, 'Show TV + OVA/Show - 02.mkv', 900)];
    expect(selectFileFromStats(stats, undefined, 1, 2).id).toBe(1);
  });

  it('matches absolute-numbered Kuroko Season 3 AniDUB files (51..75) both with absE and via minEp auto-offset', () => {
    const s3Stats = Array.from({ length: 25 }, (_, i) =>
      file(i, `Kuroko no Basuke/Kuroko no Basuke ${51 + i}.mkv`, 320_000_000)
    );
    expect(selectFileFromStats(s3Stats, undefined, 3, 1, { absoluteEpisode: 51 }).path).toBe(
      'Kuroko no Basuke/Kuroko no Basuke 51.mkv'
    );
    expect(selectFileFromStats(s3Stats, undefined, 3, 1).path).toBe(
      'Kuroko no Basuke/Kuroko no Basuke 51.mkv'
    );
    expect(selectFileFromStats(s3Stats, undefined, 3, 25).path).toBe(
      'Kuroko no Basuke/Kuroko no Basuke 75.mkv'
    );
    expect(selectFileFromStats(s3Stats, undefined, 3, 30)).toBeNull();
  });

  it('matches absoluteEpisode inside a complete 1-75 anime pack instead of falling back to episode 01', () => {
    const fullPack = Array.from({ length: 75 }, (_, i) =>
      file(i, `Kuroko no Basuke/Kuroko no Basuke ${String(1 + i).padStart(2, '0')}.mkv`, 250_000_000)
    );
    expect(selectFileFromStats(fullPack, undefined, 2, 1, { absoluteEpisode: 26 }).path).toBe(
      'Kuroko no Basuke/Kuroko no Basuke 26.mkv'
    );
    expect(selectFileFromStats(fullPack, undefined, 3, 1, { absoluteEpisode: 51 }).path).toBe(
      'Kuroko no Basuke/Kuroko no Basuke 51.mkv'
    );
  });
});

describe('selectAudioTrack', () => {
  const probe = {
    audioStreams: [
      { audioIndex: 0, lang: 'jpn', title: 'Japanese' },
      { audioIndex: 1, lang: 'rus', title: 'AniLibria' },
    ],
  };
  const externalAudios = [{ audioIndex: 1005, lang: 'rus', title: 'SHIZA Project', fileId: 5 }];

  it('picks the external dub matching the voice even if an internal Russian track exists', () => {
    const res = selectAudioTrack({ probe, externalAudios, explicitAudioIdx: null, lang: 'ru', voice: 'SHIZA Project' });
    expect(res.external?.audioIndex).toBe(1005);
  });

  it('re-picks by voice when a carried-over index points at another dub', () => {
    const res = selectAudioTrack({ probe, externalAudios: [], explicitAudioIdx: 0, lang: 'ru', voice: 'AniLibria' });
    expect(res).toEqual({ audioIdx: 1, external: null });
  });

  it('keeps an explicit index when no voice is requested', () => {
    const res = selectAudioTrack({ probe, externalAudios: [], explicitAudioIdx: 0, lang: 'ru', voice: '' });
    expect(res).toEqual({ audioIdx: 0, external: null });
  });

  it('matches custom studio track titles across episodes when explicitAudioIdx is null', () => {
    const customProbe = {
      audioStreams: [
        { audioIndex: 0, lang: 'jpn', title: 'Japanese' },
        { audioIndex: 1, lang: 'rus', title: 'AniLot' },
        { audioIndex: 2, lang: 'rus', title: 'КОМНАТА ДИДИ' },
      ],
    };
    expect(
      selectAudioTrack({ probe: customProbe, externalAudios: [], explicitAudioIdx: null, lang: 'ru', voice: 'КОМНАТА ДИДИ' })
    ).toEqual({ audioIdx: 2, external: null });
    expect(
      selectAudioTrack({ probe: customProbe, externalAudios: [], explicitAudioIdx: null, lang: 'ru', voice: 'AniLot' })
    ).toEqual({ audioIdx: 1, external: null });
  });
});

describe('findExternalAudioFilesForEpisode', () => {
  const rel = '[Deadmau- RAWS] Kimetsu.no.Yaiba.2019.S01.DTS.X264.BDRip.720p.Hi422p.Deadmauvlad';
  const f = (id: number, p: string) => ({ id, index: id, path: p, length: 50 * 1024 * 1024, zeroBasedId: true });
  const stats = [
    f(1, `${rel}/${rel}.Ep.01.mkv`),
    f(2, `${rel}/${rel}.Ep.02.mkv`),
    f(204, `${rel}/ENG Sound/${rel}.Ep.01.eng.[AdultSwim].aac.mka`),
    f(313, `${rel}/RUS Sound/${rel}.Ep.01.rus.[Wakanim].aac.mka`),
    f(194, `${rel}/ENG Sound/${rel}.Ep.02.eng.[AdultSwim].aac.mka`),
    f(330, `${rel}/RUS Sound/${rel}.Ep.02.rus.[Wakanim].aac.mka`),
  ];

  it('matches only this episode even when every name carries the season tag S01', () => {
    const ext = findExternalAudioFilesForEpisode(stats, stats[0], 1, 1);
    expect(ext.map((a: any) => a.fileId).sort()).toEqual([204, 313]);
  });

  it('labels language and studio from folder and file name', () => {
    const ext = findExternalAudioFilesForEpisode(stats, stats[0], 1, 1);
    const rus = ext.find((a: any) => a.fileId === 313);
    const eng = ext.find((a: any) => a.fileId === 204);
    expect(rus).toMatchObject({ lang: 'ru', studioTitle: 'Wakanim' });
    expect(eng).toMatchObject({ lang: 'en', studioTitle: 'AdultSwim' });
  });

  it('never falls back to an English external track for Russian', () => {
    const ext = findExternalAudioFilesForEpisode(stats, stats[0], 1, 1);
    const probe = { audioStreams: [{ audioIndex: 0, lang: 'jpn', title: '' }] };
    const res = selectAudioTrack({ probe, externalAudios: ext, explicitAudioIdx: null, lang: 'ru', voice: '' });
    expect(res.external?.fileId).toBe(313);
  });

  it('detects German external audio files and selects them only for German', () => {
    const withGer = [
      ...stats,
      f(410, `${rel}/GER Sound/${rel}.Ep.01.ger.[Peppermint].aac.mka`),
    ];
    const ext = findExternalAudioFilesForEpisode(withGer, withGer[0], 1, 1);
    const ger = ext.find((a: any) => a.fileId === 410);
    expect(ger).toMatchObject({ lang: 'de', studioTitle: 'Peppermint' });

    const probe = { audioStreams: [{ audioIndex: 0, lang: 'jpn', title: '' }] };
    const deRes = selectAudioTrack({ probe, externalAudios: ext, explicitAudioIdx: null, lang: 'de', voice: '' });
    expect(deRes.external?.fileId).toBe(410);

    const ruRes = selectAudioTrack({
      probe,
      externalAudios: ext.filter((a: any) => a.fileId !== 313),
      explicitAudioIdx: null,
      lang: 'ru',
      voice: '',
    });
    expect(ruRes.external).toBeNull();
  });
});

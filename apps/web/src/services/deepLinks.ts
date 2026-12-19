import type { LatLng, ProviderId } from '@navivote/consensus';

export interface ProviderDeepLink {
  provider: ProviderId;
  label: string;
  appUrl: string;
  universalUrl?: string;
  webUrl: string;
  note: string;
}

export function buildProviderDeepLinks(
  origin: LatLng,
  originName: string,
  destination: LatLng,
  destinationName: string,
): ProviderDeepLink[] {
  const encDest = encodeURIComponent(destinationName || '목적지');
  const encOrigin = encodeURIComponent(originName || '출발지');

  return [
    {
      provider: 'tmap',
      label: '티맵 열기',
      appUrl: `tmap://route?rStName=${encOrigin}&rStX=${origin.lng}&rStY=${origin.lat}&rGoName=${encDest}&rGoX=${destination.lng}&rGoY=${destination.lat}`,
      webUrl: 'https://www.tmap.co.kr/',
      note: '앱 미설치 시 공식 안내 페이지로 이동',
    },
    {
      provider: 'naver',
      label: '네이버지도 열기',
      appUrl: `nmap://route/car?slat=${origin.lat}&slng=${origin.lng}&sname=${encOrigin}&dlat=${destination.lat}&dlng=${destination.lng}&dname=${encDest}&appname=navivote`,
      webUrl: `https://map.naver.com/p/directions/${origin.lng},${origin.lat},${encOrigin}/${destination.lng},${destination.lat},${encDest}/-/car`,
      note: '네이버지도 웹 길찾기로 폴백',
    },
    {
      provider: 'kakao',
      label: '카카오맵 열기',
      appUrl: `kakaomap://route?sp=${origin.lat},${origin.lng}&ep=${destination.lat},${destination.lng}&by=CAR`,
      universalUrl: `https://m.map.kakao.com/scheme/route?sp=${origin.lat},${origin.lng}&ep=${destination.lat},${destination.lng}&by=CAR`,
      webUrl: `https://map.kakao.com/link/to/${encDest},${destination.lat},${destination.lng}`,
      note: 'iOS Safari 키리스 스킴 + 유니버설 링크 + 웹 폴백',
    },
  ];
}

import React, { useEffect } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconDatabaseOff,
  IconGavel,
  IconMail,
  IconShieldLock,
  IconX,
} from '@tabler/icons-react';
import { useI18n } from '../utils/i18n';

interface LegalModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ isOpen, onClose }) => {
  const { tr } = useI18n();
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="vdp-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="vdp-legal-title"
    >
      <div className="vdp-modal-card vdp-legal-card">
        <div className="vdp-modal-header">
          <div className="vdp-modal-header-left">
            <div className="vdp-modal-title-wrap">
              <h2 id="vdp-legal-title" className="vdp-modal-title">
                {tr(
                  'Правовая информация & DMCA / Отказ от ответственности',
                  'Legal Information & DMCA / Disclaimer'
                )}
              </h2>
              <div className="vdp-modal-subtitle">
                {tr(
                  'Пользовательское соглашение и принципы работы платформы',
                  'Terms of use and platform operating principles'
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            className="vdp-modal-icon-btn"
            onClick={onClose}
            aria-label={tr('Закрыть', 'Close')}
          >
            <IconX size={18} stroke={1.85} />
          </button>
        </div>

        <div className="vdp-modal-body vdp-legal-body">
          <div className="vdp-legal-alert">
            <IconAlertTriangle size={22} className="vdp-legal-alert-icon" />
            <div>
              <strong>
                {tr(
                  'Важное уведомление для пользователей и правообладателей:',
                  'Important notice for users and copyright holders:'
                )}
              </strong>{' '}
              {tr(
                'данный ресурс является исключительно поисково-навигационным клиентом и веб-интерфейсом.',
                'this service is strictly a search/navigation client and web interface.'
              )}
            </div>
          </div>

          <div className="vdp-legal-section">
            <h3 className="vdp-legal-heading">
              <IconDatabaseOff size={18} />
              {tr('1. Нехранение данных и контента', '1. No Content Hosting')}
            </h3>
            <p>
              {tr('Сайт и его серверы ', 'This website and its servers ')}
              <strong>
                {tr(
                  'не содержат, не хранят, не размещают и не распространяют',
                  'do not host, store, upload, or distribute'
                )}
              </strong>{' '}
              {tr(
                'никакие видеофайлы, аудиозаписи или иные объекты авторского права.',
                'any video files, audio recordings, or other copyrighted material.'
              )}
            </p>
            <p>
              {tr(
                'Каталог материалов, описания, постеры и связанные метаданные генерируются автоматически на основе публично доступных API открытых внешних источников (включая сторонние каталоги и кинематографические базы данных).',
                'Catalog listings, descriptions, posters, and related metadata are generated automatically from publicly available external APIs (including third-party catalogs and movie databases).'
              )}
            </p>
          </div>

          <div className="vdp-legal-section">
            <h3 className="vdp-legal-heading">
              <IconShieldLock size={18} />
              {tr(
                '2. Принцип работы (Технический посредник)',
                '2. How It Works (Technical Intermediary)'
              )}
            </h3>
            <p>
              {tr(
                'Данный веб-сервис функционирует по принципу программного проигрывателя (медиаплеера), принимающего пользовательские запросы к децентрализованным P2P-сетям (BitTorrent) и открытым внешним агрегаторам.',
                'This web service operates as a software media player that processes user queries to decentralized P2P networks (BitTorrent) and public external aggregators.'
              )}
            </p>
            <p>
              {tr(
                'Все файлы передаются напрямую между узлами пиринговых сетей либо через внешние кэширующие провайдеры, выбранные пользователем. Администрация сервиса не имеет технической возможности отслеживать или модифицировать передаваемый поток.',
                'All files are transferred directly between peers or via external caching providers selected by the user. The service administration has no technical ability to monitor or modify transferred streams.'
              )}
            </p>
          </div>

          <div className="vdp-legal-section">
            <h3 className="vdp-legal-heading">
              <IconGavel size={18} />
              {tr(
                '3. DMCA & Уведомление правообладателям',
                '3. DMCA & Notice to Copyright Holders'
              )}
            </h3>
            <p>
              {tr(
                'Мы с уважением относимся к интеллектуальной собственности и нормам законодательства (включая нормы Digital Millennium Copyright Act — DMCA).',
                'We respect intellectual property rights and applicable laws (including the Digital Millennium Copyright Act — DMCA).'
              )}
            </p>
            <p>
              {tr(
                'Поскольку мы не храним материалы на своих серверах, удаление ссылки или блокировка отображения в нашем поисковом интерфейсе не удаляет первоисточник в сети P2P. Тем не менее, при получении обоснованного запроса от законного правообладателя мы готовы исключить ссылки или идентификаторы контента из поискового индекса нашего интерфейса.',
                'Because we do not store media on our servers, removing a link or hiding a listing in our search interface does not remove the source from P2P networks. Nevertheless, upon receiving a valid request from a lawful copyright holder, we will exclude the relevant links or content identifiers from our interface.'
              )}
            </p>
          </div>

          <div className="vdp-legal-section">
            <h3 className="vdp-legal-heading">
              <IconMail size={18} />
              {tr('4. Контакты для обращений', '4. Contact Information')}
            </h3>
            <p>
              {tr(
                'Если вы являетесь правообладателем и считаете, что ваши права были нарушены, направьте обращение на электронную почту с подтверждением ваших исключительных прав:',
                'If you are a copyright holder and believe your rights have been infringed, please email us with proof of your exclusive rights:'
              )}
            </p>
            <div className="vdp-legal-email">
              <code>abuse@vdp.local</code>{' '}
              <em>
                {tr(
                  '(или свяжитесь с администрацией домена)',
                  '(or contact the domain administration)'
                )}
              </em>
            </div>
          </div>
        </div>

        <div className="vdp-legal-footer">
          <button type="button" className="vdp-btn-primary" onClick={onClose}>
            <IconCheck size={16} />
            <span>{tr('Понятно', 'Got it')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

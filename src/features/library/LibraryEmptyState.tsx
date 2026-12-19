import { Link } from "react-router-dom";
import { Compass } from "lucide-react";
import {EmptySpirit} from "../../components/spirit/EmptySpirit";
import { useTranslation } from "../../hooks/useTranslation";

export function LibraryEmptyState({ filtered, onClearFilters }: { filtered?: boolean; onClearFilters?: () => void }) {
  const { t } = useTranslation();
  return <div className="yomi-route-empty"><div>
    <EmptySpirit scene={filtered?"search":"shelf"}/>
    <h2>{t(filtered ? "library_no_matches" : "library_empty")}</h2>
    <p>{t(filtered ? "library_try_filters" : "library_empty_detail")}</p>
    {filtered ? <button className="yomi-button yomi-button-secondary mt-5" onClick={onClearFilters}>{t("clear_filters")}</button> : <Link to="/browse/sources" className="yomi-button yomi-button-primary mt-5"><Compass aria-hidden="true" />{t("discover_books")}</Link>}
  </div></div>;
}

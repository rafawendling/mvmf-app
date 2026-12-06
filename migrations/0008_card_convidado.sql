-- Cards: fixos sempre têm card; convidados só quando o administrador marca (os mais frequentes)
ALTER TABLE jogadores ADD COLUMN card_convidado INTEGER NOT NULL DEFAULT 0;

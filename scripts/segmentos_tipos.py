"""Segmentos e especialidades do comércio (CNAE e nome) do painel da Associação. Usado por segmentos_associacao.py."""
import re
import unicodedata
sa=lambda s:unicodedata.normalize('NFD',s or '').encode('ascii','ignore').decode().lower()
# (segmento, [(especialidade, regex CNAE, regex no nome)]) — a primeira regra de CNAE que casar é a base; o nome, dentro do segmento, refina
S=[
('Alimentação',[
 ('Sanduíche e hambúrguer','',r'burgu?er\w*|burguer\w*|hamburg\w*|sandu\w*|hot ?dog\w*|lanches|subway|mc ?donald\w*|bobs|burger king|dogao|dog'),
 ('Pizzaria','',r'pizza\w*|pizzaria\w*|forneria|esfih\w*|esfirr\w*'),
 ('Japonês e oriental','',r'sushi\w*|japa|japones\w*|japanese|temaki\w*|oriental|chines\w*|china in box|yakisoba|poke\w*'),
 ('Açaí, sorvete e doces','1053|4637106|4721104|10937',r'acai\w*|sorvet\w*|gelat\w*|picole\w*|doce\w*|doceria|brigad\w*|chocolat\w*|confeit\w*|bolos?|cake\w*|cupcake\w*|milk ?shake\w*'),
 ('Churrasco e espetinho','',r'churrasc\w*|espet\w*|grill|brasa|steak\w*|jantinha\w*|parrilla|costela\w*'),
 ('Pamonha, salgado e pastel','',r'pamonh\w*|salgad\w*|past(?:el|eis|elaria)\w*|coxinha\w*|empad\w*|biscoit\w*|tapioc\w*'),
 ('Café','',r'cafe|cafes|cafeteria\w*|coffee\w*|caffe'),
 ('Padaria','1091|4721102',r'padaria\w*|panificadora\w*|paes|pao|bakery'),
 ('Marmita e entrega','5620104',r'marmit\w*|delivery|quentinha\w*|comida caseira'),
 ('Bar e petiscos','561120[45]',r'bar|boteco|buteko|butequim|gastrobar|choperia|pub|cervejaria'),
 ('Bufê','562010[123]',r'buffet\w*|bufe'),
 ('Lanchonete e suco','5611203|5612',r'lanchonete\w*|sucos?'),
 ('Restaurante','5611201',''),
 ]),
('Mercados e bebidas',[
 ('Açougue e peixaria','47229|10112|1013|46346|46338|1011',r'acougue\w*|carnes|casa de carne\w*|peixaria\w*'),
 ('Hortifruti','47245|46338|4633',r'hortifrut\w*|verdur\w*|frutaria|sacolao'),
 ('Bebidas','47237|4635',r'bebidas|adega\w*|vinhos?|distribuidora de bebidas|cerveja\w*'),
 ('Suplementos e naturais','',r'suplement\w*|naturais|nutrition|whey\w*|integrais'),
 ('Supermercado e mercearia','4712|47113|4729602|47130',r'mercado\w*|supermerc\w*|mercearia\w*|emporio\w*|conveniencia\w*'),
 ('Produtos alimentícios','4729|4721|4639|4637|1096|4691|10[2-9]|4631|4632|4634|4623101',''),
 ]),
('Saúde',[
 ('Academia','9313',r'academia\w*|crossfit|fitness|gym|smart ?fit|bluefit|musculacao|treinamento funcional'),
 ('Pilates e fisioterapia','8650004',r'pilates|fisioterap\w*|fisio'),
 ('Dentista','8630504|3250706',r'odont\w*|dent(?:al|ista|istas|aria)|orto(?:dont\w*)|sorriso|oral'),
 ('Psicologia','8650003',r'psic\w*|terapia cognitiva'),
 ('Farmácia','477170[123]',r'farmac\w*|drogaria\w*|drogasil|droga\w*'),
 ('Exames e laboratório','8640|8630502',r'laboratori\w*|diagnostic\w*|imagem|radiolog\w*|ultrass\w*'),
 ('Nutrição','8650002',r'nutri\w*'),
 ('Fonoaudiologia','8650006',r'fono\w*'),
 ('Dermatologia','',r'dermat\w*'),
 ('Oftalmologia','',r'oftalm\w*|olhos'),
 ('Ortopedia','',r'ortoped\w*'),
 ('Pediatria','',r'pediatr\w*'),
 ('Cardiologia','',r'cardio\w*'),
 ('Home care e idosos','87[12]|86224|8621|8800',r'home ?care|idosos|geriatr\w*'),
 ('Artigos médicos','4773|4645|4644|32507',''),
 ('Terapias e cuidados','8690|8650',''),
 ('Hospital e pronto-socorro','8610',''),
 ('Consultório e clínica médica','8630|8660|8888',''),
 ]),
('Esporte e lazer',[
 ('Artes marciais','',r'jiu ?-?jitsu|karate|judo|muay ?thai|taekwondo|boxe|lutas?|capoeira'),
 ('Futebol e quadras','',r'futebol|society|soccer|beach tennis|futevolei|arena|tenis'),
 ('Natação','',r'natacao|swim\w*|aqua\w*'),
 ('Loja de esporte','4763602|4763604|32302',''),('Bicicleta','4763603|9529104|3092',r'bike\w*|biciclet\w*|ciclo'),
 ('Brinquedos','4763601',r'brinquedo\w*|toys?'),
 ('Ensino de esportes','85911',''),('Clubes e eventos esportivos','93[12]',''),
 ]),
('Beleza',[
 ('Barbearia','',r'barbe\w*|barber\w*'),
 ('Unhas','',r'unhas?|nail\w*|esmalt\w*|manicure'),
 ('Sobrancelha e cílios','',r'sobrancelh\w*|cilios|lash\w*|brow\w*'),
 ('Depilação','',r'depil\w*|laser'),
 ('Cosméticos e perfumaria','47725|4646|2063',r'cosmetic\w*|perfum\w*|boticario|natura'),
 ('Salão de beleza','9602501',r'cabel\w*|salao|hair'),
 ('Estética','9602502',r'estetic\w*'),
 ('Tatuagem e piercing','9609206',r'tattoo\w*|tatu\w*|piercing\w*'),('Sauna e spa','9609205',r'spa'),
 ]),
('Moda e presentes',[
 ('Calçados','47822|1531|1540',r'calcad\w*|sapat\w*|tenis|shoes?'),
 ('Óptica','4774',r'otica\w*|optica\w*|oculos'),
 ('Joias e bijuterias','47831|3211|3212|4649410|9529106|4789001',r'joia\w*|semi ?joia\w*|joalheria|bijou\w*|bijut\w*'),
 ('Moda íntima e praia','1411',r'lingerie\w*|intima|biquini\w*|praia'),
 ('Moda infantil','',r'kids|infantil|baby|bebe'),
 ('Moda fitness','',r'fitness|fit'),
 ('Bolsas e viagem','47822?02|1521|9529101',r'bolsas?'),
 ('Costura e confecção','141|142|134|1351|1359|1323|1311|1353|4641|4755',r'costura\w*|atelier|confecc\w*'),
 ('Roupas','4781|4642|4616|1352',''),
 ('Presentes e variedades','4789|4785|4713|4759899|47',''),
 ]),
('Casa e construção',[
 ('Móveis','47547|3101|3103|4649404|4754701|3329501|9529105',r'moveis|marcenaria|planejados|estofad\w*'),
 ('Colchões','4754702',r'colch\w*'),
 ('Cortinas, tapetes e tecidos','4759801|47555|47553',r'cortina\w*|tapec\w*|persiana\w*'),
 ('Iluminação e elétrica','4754703|47423|43215|4673|4329104|4649406',r'iluminac\w*|eletric\w*'),
 ('Ar-condicionado','4322302|3314707',r'ar ?condicionado|refrigerac\w*|climatiz\w*'),
 ('Tintas e pintura','47415|4330404|46796',r'tintas?|pintura\w*'),
 ('Vidros, mármore e serralheria','4743|2391|4744006|2542|2512|2511|2319|4679602|2539|25993',r'vidr\w*|marmor\w*|granit\w*|serralh\w*|esquadri\w*'),
 ('Ferragens e material de construção','4744|4672|4679|4613|4671|4685|2330|2349|1622',r'material de construcao|materiais de construcao|ferragens'),
 ('Arquitetura e interiores','7111|7410202|7119703',r'arquitet\w*|interiores|decorac\w*'),
 ('Engenharia e projetos','7112|7119|7120',r'engenharia'),
 ('Eletrodomésticos','47539|47571|9521|2759',''),
 ('Utilidades e decoração','4759801|47598|4756|4647801|3299006',''),
 ('Hidráulica e reformas','4322301|4330|4399|4329|4391|4322303',''),
 ('Aluguel de equipamentos','7732',''),
 ('Construtoras e obras','41204|42|43',''),
 ]),
('Veículos',[
 ('Lava-jato','4520005',r'lava ?jato\w*|lavajato|estetica automotiva|car wash'),
 ('Pneus e alinhamento','4530705|4530702|4520004|4520006|2212|2211',r'pneus?|borrachari\w*|alinhamento'),
 ('Funilaria e pintura','4520002|4520008',r'funilaria|lanternagem|martelinho'),
 ('Motos','454',r'motos?|motociclet\w*'),
 ('Som e acessórios','4520007',r'som|insulfilm|acessorios'),
 ('Elétrica automotiva','4520003',r'auto ?eletric\w*|baterias?'),
 ('Oficina mecânica','4520001|2950',r'mecanic\w*|oficina'),
 ('Posto de combustível','4731',r'posto'),
 ('Locadora','7711|7719',r'rent a car|locadora'),
 ('Autoescola','8599601',r'auto ?-?escola\w*|cfc'),
 ('Autopeças e lubrificantes','45307|4732|4530|2949',r'auto ?-?pecas'),
 ('Compra e venda de veículos','4511|4512',''),
 ]),
('Animais',[
 ('Veterinário','7500|4771704|4644302',r'veterinar\w*'),
 ('Banho e tosa','9609208|9609202',r'tosa|banho'),
 ('Hotel e creche pet','9609207',''),
 ('Pet shop','4789004|1066|0159802|4623109',r'pet ?shop|pet'),
 ]),
('Educação',[
 ('Idiomas','85937',r'idiomas|ingles|english|wizard|ccaa|fisk|cna|language\w*'),
 ('Música','8592903|47563',r'music\w*'),('Dança','8592901',r'danca\w*|ballet|dance'),
 ('Arte e cultura','85929|8592',''),
 ('Creche e pré-escola','8511|8512',r'creche|bercario|infantil'),
 ('Escola','8513|8520|8541',r'colegio|escola'),
 ('Faculdade e pós','853',r'faculdade|universidade'),
 ('Concursos e reforço','8599605',r'concursos?|reforco|vestibular|kumon'),
 ('Informática','8599603',r'informatica'),
 ('Papelaria e livraria','4761|58|4647802',r'papelaria|livraria'),
 ('Cursos e treinamentos','85',''),
 ]),
('Tecnologia',[
 ('Celulares','4752|9512',r'celular\w*|iphone|smartphone\w*|cell\w*'),
 ('Assistência técnica','9511|4751202',r'assistencia tecnica|conserto'),
 ('Loja de informática','4751|4651|4652|2622|4789007|7733',''),
 ('Internet e telecom','61',r'telecom\w*|internet'),
 ('Software e sistemas','62|63',''),
 ]),
('Imóveis',[('Condomínios prediais','8112',''),('Imobiliária e corretagem','68218|6821|6822',r'imobiliaria'),('Loteamento e incorporação','6810203|4110',''),('Imóveis próprios','6810','')]),
('Direito e finanças',[
 ('Advocacia','69117',r'advoca\w*|advogad\w*'),('Contabilidade','6920',r'contab\w*'),('Cartório','6912',''),
 ('Seguros e planos','6622|6629|6621|6511|6550|6450',r'seguros?'),('Holdings e participações','6462|6463|6461|6810999',''),('Bancos e crédito','64|661|663|6619|8299706',''),
 ('Cobrança','8291',''),('Consultoria','7020|7490103|7210',''),
 ]),
('Turismo e eventos',[
 ('Agência de viagens','79',r'viagens|turismo'),('Hotel e pensão','55',r'hotel'),
 ('Festas e decoração','8230|5620102|7729202|4789002',r'festas?|flor\w*|floricultura|decorac\w*'),('Fotografia e filmagem','7420|4789008',r'foto\w*'),
 ('Shows e cultura','90|91|9329|5920|5914',''),
 ]),
('Publicidade e gráfica',[
 ('Gráfica e impressão','18|4329101|3299003|3299004|8219901|4618403',r'grafica\w*|impress\w*'),
 ('Produção de vídeo e som','59|60',''),('Design','7410',r'design'),('Marketing e promoção','73',''),
 ]),
('Serviços',[
 ('Lavanderia','9601',r'lavanderia\w*'),('Chaveiro','9529102',r'chaveir\w*'),
 ('Limpeza e dedetização','81214|8129|8122|4789005|4649408',r'limpeza|dedetiz\w*'),('Segurança e alarmes','80',r'alarmes?|seguranca'),
 ('Jardinagem e paisagismo','8130',r'jardin\w*|paisag\w*'),('Motoboy e entregas','532',r'motoboy|entregas?|express'),
 ('Mudança e frete','49302',r'mudancas?|fretes?'),('Outros transportes','49|50|51|52|53',''),('Gás de cozinha','47849',r'gas'),
 ('Funerária','9603',''),('Consertos em geral','33|95',''),('Representação comercial','461',''),
 ('Aluguel de equipamentos','77',''),('Mão de obra e empregos','78|9700',''),('Apoio a empresas','82|7490|8111|74|77403|9609',''),
 ]),
('Indústria, atacado e agro',[('Agropecuária','0[1-3]|4623|4683|4661|2833',''),('Atacado','46',''),('Mineração e energia','0[5-9]|35|36|37|38|4687|39',''),('Indústria','[123]','')]),
('Entidades',[('Associações e sindicatos','94',''),('Órgãos públicos','84|88|99','')]),
]
REG=[(s,e,re.compile('(?:'+c+')') if c else None,re.compile(r'\b(?:'+n+r')\b') if n else None) for s,l in S for e,c,n in l]
SO_NOME={'Alimentação':'56|1091|1053|4721|1096|4729','Saúde':'86|87|4771|4773|9313|8591|9609','Beleza':'9602|4772|4646|9609|8599','Moda e presentes':'47[58]|4782|14|4774|4642|4616|4789','Esporte e lazer':'93|8591|4763','Mercados e bebidas':'47[12]|4635|4639|4637','Veículos':'45|4731|7711|8599','Animais':'7500|4789004|9609|4771704','Educação':'85|4761','Casa e construção':'41|42|43|47[45]|71|3101|4330|7410|9529|2512|2542|4744','Tecnologia':'4751|4752|95|61|62|4651','Imóveis':'68|8112','Direito e finanças':'69|66|64|7020','Turismo e eventos':'79|8230|55|7420|4789002|7729','Publicidade e gráfica':'73|18|74|8219','Serviços':'96|95|81|80|49|53|4784|82','Entidades':'94'}
def tipos(cnae,nome):
    n=sa(nome);base=None;melhor=-1
    for s,e,c,r in REG:
        if c:
            m=c.match(cnae)
            if m and len(m[0])>melhor: base=(s,e);melhor=len(m[0])
    if not base: base=('Serviços','Apoio a empresas')
    nomes=[(s,e) for s,e,c,r in REG if r and s in SO_NOME and re.match('(?:'+SO_NOME[s]+')',cnae) and r.search(n)]
    nomes=[x for x in nomes if x[0]==base[0]] or [x for x in nomes if base[0] in('Serviços','Entidades','Esporte e lazer')]
    return list(dict.fromkeys(nomes or [base]))

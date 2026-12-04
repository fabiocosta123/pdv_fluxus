"use client";
import React from "react";
import { useRouter } from "next/navigation";
import {
  ShoppingCart,
  Receipt,
  BarChart3,
  TrendingUp,
  LayoutDashboard,
  LayoutGrid,
  KeyRound,
  BadgePercent,
} from "lucide-react";
import { useAuth } from "./components/AccessGate";
import { canAccessPath } from "@/modules/auth/access";

export default function HomePage() {
  const router = useRouter();
  const user = useAuth();

  const menuItems = [
    {
      title: "Frente de Caixa",
      description: "Vendas, abertura e fechamento",
      icon: <ShoppingCart className="w-8 h-8" />,
      color: "bg-blue-600",
      path: "/pdv",
    },
    {
      title: "Vendas",
      description: "Histórico, impressão e estorno",
      icon: <Receipt className="w-8 h-8" />,
      color: "bg-sky-700",
      path: "/sales",
    },
    {
      title: "Relatórios",
      description: "Histórico de fechamentos",
      icon: <BarChart3 className="w-8 h-8" />,
      color: "bg-purple-600",
      path: "/report/cashier",
    },
    {
      title: "Minha senha",
      description: "Troque a senha desta conta",
      icon: <KeyRound className="w-8 h-8" />,
      color: "bg-zinc-700",
      path: "/account/password",
    },
  ];

  const officePaths = ["/inventory", "/purchases", "/finance", "/management/customer", "/settings", "/users"];
  const allowed = user ? menuItems.filter((item) => canAccessPath(user.role, item.path)) : [];
  const visibleItems = user
    ? [
        ...allowed.filter((item) => item.path !== "/account/password"),
        ...(officePaths.some((path) => canAccessPath(user.role, path))
          ? [
              {
                title: "Gestão",
                description: "Estoque, compras, financeiro e cadastros",
                icon: <LayoutGrid className="w-8 h-8" />,
                color: "bg-amber-600",
                path: "/management",
              },
              ...(canAccessPath(user.role, "/promotions")
                ? [
                    {
                      title: "Promoção",
                      description: "Ofertas e campanhas por período",
                      icon: <BadgePercent className="w-8 h-8" />,
                      color: "bg-rose-600",
                      path: "/promotions",
                    },
                  ]
                : []),
            ]
          : []),
        ...allowed.filter((item) => item.path === "/account/password"),
      ]
    : [];

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans">
      <nav className="bg-white border-b px-6 py-4 flex justify-between items-center shadow-sm">
        <div className="flex items-center gap-3">
          <div className="bg-blue-600 p-2 rounded-xl shadow-blue-200 shadow-lg">
            <LayoutDashboard className="text-white w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black text-gray-800 tracking-tighter uppercase">
            Fluxus <span className="text-blue-600 font-extrabold">PDV</span>
          </h1>
        </div>

        <div className="flex items-center gap-4">
          {user && (
            <div className="text-right">
              <p className="text-sm font-black text-gray-800">{user.name}</p>
              <p className="text-[10px] font-bold text-gray-400 uppercase">{user.roleLabel}</p>
            </div>
          )}
          <button onClick={logout} className="text-sm font-bold text-gray-500 hover:text-gray-800">
            Sair
          </button>
        </div>
      </nav>

      <main className="flex-1 p-6 lg:p-12 max-w-7xl mx-auto w-full">
        <div className="mb-10 bg-gradient-to-br from-blue-700 to-blue-500 rounded-[2rem] p-8 lg:p-12 text-white shadow-2xl relative overflow-hidden transition-all">
          <TrendingUp className="absolute right-[-20px] bottom-[-20px] w-64 h-64 text-white/10 rotate-12" />
          <div className="relative z-10">
            <h2 className="text-3xl lg:text-4xl font-black mb-3">Painel Administrativo</h2>
            <p className="text-blue-100 text-lg max-w-md font-medium">
              {user ? `Olá, ${user.name}. Escolha o que vai usar.` : "Selecione um módulo abaixo para começar a operar."}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
          {visibleItems.map((item) => (
            <button
              key={item.path}
              onClick={() => router.push(item.path)}
              className="group relative flex flex-col p-8 rounded-[2rem] transition-all duration-300 border-2 text-left bg-white border-transparent hover:border-blue-500 hover:shadow-2xl hover:-translate-y-2"
            >
              <div className={`${item.color} w-16 h-16 rounded-2xl flex items-center justify-center text-white mb-6 shadow-xl group-hover:scale-110 transition-transform duration-500`}>
                {item.icon}
              </div>
              <h3 className="text-xl font-black text-gray-800 mb-2 group-hover:text-blue-600 transition-colors">
                {item.title}
              </h3>
              <p className="text-sm text-gray-500 font-medium leading-relaxed">
                {item.description}
              </p>
            </button>
          ))}
        </div>
      </main>

      <footer className="p-8 text-center text-gray-400 text-xs font-bold uppercase tracking-widest">
        Fluxus System &copy; 2026 • Tecnologia para Varejo
      </footer>
    </div>
  );
}
